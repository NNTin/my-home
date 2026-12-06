import { median, quantile } from '../hands/stats';
import type { LocateMap, ModeledDoor, Segment } from './map';
import type { PlanPoint } from './match';
import { separation } from './trajectory-views';
import type { GeometryView } from './walk-geometry-anchors';

const MAX_OFFSET_M = 0.55;
const MAX_SPREAD_M = 0.22;
const REPEAT_TOLERANCE_M = 0.16;

type Kind = 'wall' | 'jamb' | 'fixture';

interface Surface {
  key: string;
  kind: Kind;
  start: PlanPoint;
  direction: PlanPoint;
  normal: PlanPoint;
  length: number;
  visibleSide: number;
}

export interface WalkGeometry {
  map: LocateMap;
  walks: readonly (readonly GeometryView[])[];
}

interface Hit {
  surface: Surface;
  offsetM: number;
  alongM: number;
}

interface ViewMeasure {
  offsetM: number;
  fromM: number;
  toM: number;
  origin: PlanPoint;
}

interface Evidence {
  walk: number;
  offsetM: number;
  spreadM: number;
  views: number;
  spanM: number;
  viewSide: string;
}

export interface GeometryRow {
  key: string;
  kind: Kind;
  evidence: Evidence[];
  repeated: boolean;
}

export interface SpanRequest {
  label: string;
  from: string;
  to: string;
}

const dot = (a: PlanPoint, b: PlanPoint) => a.x * b.x + a.z * b.z;
const delta = (a: PlanPoint, b: PlanPoint) => ({ x: a.x - b.x, z: a.z - b.z });

function surfaceOf(kind: Kind, key: string, segment: Segment, visibleSide = 0): Surface | null {
  const x = segment.bx - segment.ax;
  const z = segment.bz - segment.az;
  const length = Math.hypot(x, z);
  if (length < 0.04) return null;
  return {
    key,
    kind,
    start: { x: segment.ax, z: segment.az },
    direction: { x: x / length, z: z / length },
    normal: { x: -z / length, z: x / length },
    length,
    visibleSide,
  };
}

function jambs(door: ModeledDoor) {
  const dx = door.bx - door.ax;
  const dz = door.bz - door.az;
  const half = door.halfThickness / Math.hypot(dx, dz);
  return [
    { x: door.ax, z: door.az, label: 'start', side: 1 },
    { x: door.bx, z: door.bz, label: 'end', side: -1 },
  ].map(({ x, z, label, side }) =>
    surfaceOf(
      'jamb',
      `jamb:${door.id}:${label}`,
      {
        ax: x - dz * half,
        az: z + dx * half,
        bx: x + dz * half,
        bz: z - dx * half,
        weight: door.weight,
      },
      side,
    ),
  );
}

function surfacesOf(map: LocateMap) {
  const recovery = map.recovery;
  if (!recovery) return [];
  const wallFaces = map.segments.flatMap((s) => {
    if (s.levelId !== recovery.levelId || !s.featureId || !s.face) return [];
    return surfaceOf('wall', `wall:${s.featureId}:${s.face}`, s, s.face) ?? [];
  });
  const counts = new Map<string, number>();
  const fixtures = (recovery.objects ?? []).flatMap((s) => {
    if (!s.featureId) return [];
    const index = (counts.get(s.featureId) ?? 0) + 1;
    counts.set(s.featureId, index);
    return surfaceOf('fixture', `fixture:${s.featureId}:${index}`, s) ?? [];
  });
  return [...wallFaces, ...fixtures, ...(recovery.doors ?? []).flatMap(jambs)].filter(
    (s) => s !== null,
  );
}

type GeometryPoint = GeometryView['points'][number];

function hitOf(surface: Surface, origin: PlanPoint, point: GeometryPoint): Hit | null {
  if (surface.kind !== 'fixture' && point.height < 1.1) return null;
  const from = delta(origin, surface.start);
  const local = delta(point, surface.start);
  const offsetM = dot(local, surface.normal);
  if (Math.abs(offsetM) > MAX_OFFSET_M) return null;
  const along = dot(local, surface.direction);
  const margin = surface.kind === 'wall' ? 0.08 : 0;
  if (along < margin || along > surface.length - margin) return null;
  const originNormal = dot(from, surface.normal);
  if (surface.visibleSide && (originNormal - offsetM) * surface.visibleSide <= 0.1) return null;
  const incidence = Math.abs(originNormal - offsetM) / separation(origin, point);
  return incidence >= 0.36 ? { surface, offsetM, alongM: dot(point, surface.direction) } : null;
}

function closest(surfaces: readonly Surface[], origin: PlanPoint, point: GeometryPoint) {
  let best: Hit | null = null;
  let rival = Infinity;
  for (const surface of surfaces) {
    const hit = hitOf(surface, origin, point);
    if (!hit) continue;
    const distance = Math.abs(hit.offsetM);
    if (!best || distance < Math.abs(best.offsetM)) {
      if (best && best.surface.key !== surface.key) rival = Math.abs(best.offsetM);
      best = hit;
    } else if (surface.key !== best.surface.key) rival = Math.min(rival, distance);
  }
  return best && rival - Math.abs(best.offsetM) > 0.035 ? best : null;
}

function viewRows(surfaces: readonly Surface[], { origin, points }: GeometryView) {
  const hits = new Map<string, Hit[]>();
  for (const point of points) {
    const hit = closest(surfaces, origin, point);
    if (!hit) continue;
    const group = hits.get(hit.surface.key) ?? [];
    group.push(hit);
    hits.set(hit.surface.key, group);
  }
  const rows = new Map<string, ViewMeasure>();
  for (const [key, group] of hits) {
    if (group.length < 4) continue;
    const offsetM = median(group.map((hit) => hit.offsetM));
    if (offsetM === null) continue;
    const inliers = group.filter((hit) => Math.abs(hit.offsetM - offsetM) <= 0.1);
    if (inliers.length < 4 || inliers.length < 0.6 * group.length) continue;
    const along = inliers.map((hit) => hit.alongM);
    rows.set(key, { origin, offsetM, fromM: Math.min(...along), toM: Math.max(...along) });
  }
  return rows;
}

function evidenceOf(surface: Surface, walk: number, views: ViewMeasure[]): Evidence | null {
  const first = views[0];
  if (
    !first ||
    views.length < 3 ||
    !views.some(({ origin }) => separation(first.origin, origin) >= 0.25)
  )
    return null;
  const spanM =
    Math.max(...views.map(({ toM }) => toM)) - Math.min(...views.map(({ fromM }) => fromM));
  if (spanM < (surface.kind === 'wall' ? 0.4 : 0.045)) return null;
  const offsets = views.map(({ offsetM }) => offsetM);
  const offsetM = median(offsets);
  const low = quantile(offsets, 0.1);
  const high = quantile(offsets, 0.9);
  if (offsetM === null || low === null || high === null) return null;
  const sides = new Set(
    views.map(({ origin }) =>
      dot(delta(origin, surface.start), surface.direction) >= surface.length / 2 ? '+' : '−',
    ),
  );
  return {
    walk,
    offsetM,
    spreadM: high - low,
    views: views.length,
    spanM,
    viewSide: [...sides].sort().join('/'),
  };
}

function repeated(evidence: readonly Evidence[]) {
  const offsets = evidence.map(({ offsetM }) => offsetM);
  return (
    evidence.length >= 2 &&
    evidence.every(({ spreadM }) => spreadM <= MAX_SPREAD_M) &&
    Math.max(...offsets) - Math.min(...offsets) <= REPEAT_TOLERANCE_M
  );
}

export function measureGeometry({ map, walks }: WalkGeometry) {
  const surfaces = surfacesOf(map);
  const byKey = new Map(surfaces.map((surface) => [surface.key, surface]));
  const rows = new Map<string, GeometryRow>();
  walks.forEach((views, index) => {
    const perFeature = new Map<string, ViewMeasure[]>();
    for (const view of views)
      for (const [key, measure] of viewRows(surfaces, view)) {
        const measures = perFeature.get(key) ?? [];
        measures.push(measure);
        perFeature.set(key, measures);
      }
    for (const [key, measures] of perFeature) {
      const surface = byKey.get(key);
      if (!surface) continue;
      const evidence = evidenceOf(surface, index + 1, measures);
      if (!evidence) continue;
      const row = rows.get(key) ?? { key, kind: surface.kind, evidence: [], repeated: false };
      row.evidence.push(evidence);
      rows.set(key, row);
    }
  });
  for (const row of rows.values()) row.repeated = repeated(row.evidence);
  return { rows, surfaces: byKey };
}

type Measurements = ReturnType<typeof measureGeometry>;

function pairedChanges(a: GeometryRow | undefined, b: GeometryRow | undefined, sign: number) {
  if (!a?.repeated || !b?.repeated) return [];
  return a.evidence.flatMap((from) => {
    const to = b.evidence.find(({ walk }) => walk === from.walk);
    return to ? [sign * to.offsetM - from.offsetM] : [];
  });
}

function estimate(base: number, changes: readonly number[]) {
  const shift = median(changes);
  if (
    changes.length < 2 ||
    shift === null ||
    Math.max(...changes) - Math.min(...changes) > REPEAT_TOLERANCE_M
  )
    return null;
  return Math.abs(base + shift);
}

export function doorWidth(measured: Measurements, door: ModeledDoor) {
  const a = measured.rows.get(`jamb:${door.id}:start`);
  const b = measured.rows.get(`jamb:${door.id}:end`);
  const modelM = Math.hypot(door.bx - door.ax, door.bz - door.az);
  return { modelM, observedM: estimate(modelM, pairedChanges(a, b, 1)) };
}

export function wallSpan(measured: Measurements, { from, to }: SpanRequest) {
  const a = measured.surfaces.get(from);
  const b = measured.surfaces.get(to);
  if (a?.kind !== 'wall' || b?.kind !== 'wall' || from === to) return null;
  const orientation = dot(a.normal, b.normal);
  if (Math.abs(orientation) < 0.995) return null;
  const base = dot(delta(b.start, a.start), a.normal);
  if (base * a.visibleSide <= 0 || base * orientation * b.visibleSide >= 0) return null;
  const changes = pairedChanges(measured.rows.get(from), measured.rows.get(to), orientation);
  return { modelM: Math.abs(base), observedM: estimate(base, changes) };
}
