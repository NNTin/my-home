import {
  catalog,
  effectiveParams,
  footprintsOf,
  transform,
  type HomeModel,
  type SeedPlacement,
} from '@my-home/shared';
import type { PlanPoint } from './match';

export const BAND = { low: 1.1, high: 2.3 };
const OPENING_CLEARANCE_M = 0.05;
const END_MARGIN_M = 0.08;
const FURNITURE_MARGIN_M = 0.08;

export interface Feature {
  key: string;
  kind: 'face' | 'jamb';
  wallId: string;
  openingId?: string;
  side: 1 | -1;
  exterior: boolean;
  a: PlanPoint;
  d: PlanPoint;
  n: PlanPoint;
  length: number;
  low: number;
  high: number;
}

type Wall = HomeModel['walls'][number];
type Opening = HomeModel['openings'][number];

const add = (a: PlanPoint, b: PlanPoint, k = 1) => ({ x: a.x + b.x * k, z: a.z + b.z * k });

function axes(wall: Wall) {
  const a = { x: wall.start.x.value, z: wall.start.z.value };
  const run = { x: wall.end.x.value - a.x, z: wall.end.z.value - a.z };
  const length = Math.hypot(run.x, run.z);
  const d = { x: run.x / (length || 1), z: run.z / (length || 1) };
  return { a, d, normal: { x: -d.z, z: d.x }, length };
}

function gaps(openings: readonly Opening[], length: number) {
  const cuts = openings
    .map((o) => [
      o.offset.value - OPENING_CLEARANCE_M,
      o.offset.value + o.width.value + OPENING_CLEARANCE_M,
    ])
    .sort((p, q) => (p[0] ?? 0) - (q[0] ?? 0));
  const pieces: [number, number][] = [];
  let from = END_MARGIN_M;
  for (const [start = 0, end = 0] of cuts) {
    if (start > from) pieces.push([from, Math.min(start, length - END_MARGIN_M)]);
    from = Math.max(from, end);
  }
  if (length - END_MARGIN_M > from) pieces.push([from, length - END_MARGIN_M]);
  return pieces.filter(([p, q]) => q - p > 0.1);
}

function facesOf(wall: Wall, openings: readonly Opening[]): Feature[] {
  const { a, d, normal, length } = axes(wall);
  const half = wall.thickness.value / 2;
  return ([1, -1] as const).flatMap((side) =>
    gaps(openings, length).map(([from, to]) => ({
      key: `wall:${wall.id}:${side}`,
      kind: 'face' as const,
      wallId: wall.id,
      side,
      exterior: wall.kind === 'exterior',
      a: add(add(a, normal, side * half), d, from),
      d,
      n: { x: normal.x * side, z: normal.z * side },
      length: to - from,
      ...BAND,
    })),
  );
}

function jambsOf(wall: Wall, opening: Opening): Feature[] {
  const { a, d, normal } = axes(wall);
  const half = wall.thickness.value / 2;
  const low = Math.max(BAND.low, opening.sill.value + OPENING_CLEARANCE_M);
  const high = Math.min(BAND.high, opening.sill.value + opening.height.value - OPENING_CLEARANCE_M);
  if (high - low < 0.2) return [];
  const ends = [
    { label: 'start', along: opening.offset.value, side: 1 as const },
    { label: 'end', along: opening.offset.value + opening.width.value, side: -1 as const },
  ];
  return ends.map(({ label, along, side }) => ({
    key: `jamb:${opening.id}:${label}`,
    kind: 'jamb' as const,
    wallId: wall.id,
    openingId: opening.id,
    side,
    exterior: wall.kind === 'exterior',
    a: add(add(a, d, along), normal, -half),
    d: normal,
    n: { x: d.x * side, z: d.z * side },
    length: 2 * half,
    low,
    high,
  }));
}

export function featuresOf(model: HomeModel, levelId: string): Feature[] {
  const walls = model.walls.filter((wall) => wall.levelId === levelId);
  return walls.flatMap((wall) => {
    const openings = model.openings.filter((o) => o.wallId === wall.id);
    return [...facesOf(wall, openings), ...openings.flatMap((o) => jambsOf(wall, o))];
  });
}

type Footprint = (readonly [number, number])[];
const types = new Map(catalog.types.map((type) => [type.id, type]));

export function furnitureOf(
  placements: readonly (SeedPlacement & { removedAt?: string | null })[],
  levelId: string,
): Footprint[] {
  return placements.flatMap((placement) => {
    const type = types.get(placement.typeId);
    if (!type || placement.levelId !== levelId || placement.removedAt) return [];
    const { values } = effectiveParams(type, placement.params);
    const { x, z } = placement.position;
    return footprintsOf(type, values).map((local) => transform(local, [x, z], placement.rotationY));
  });
}

function nearEdge(p: PlanPoint, [ax, az]: readonly number[], [bx, bz]: readonly number[]) {
  const dx = (bx ?? 0) - (ax ?? 0);
  const dz = (bz ?? 0) - (az ?? 0);
  const l2 = dx * dx + dz * dz || 1;
  const u = Math.max(0, Math.min(1, ((p.x - (ax ?? 0)) * dx + (p.z - (az ?? 0)) * dz) / l2));
  return Math.hypot((ax ?? 0) + u * dx - p.x, (az ?? 0) + u * dz - p.z) < FURNITURE_MARGIN_M;
}

function inFootprint(p: PlanPoint, polygon: Footprint) {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i] ?? [0, 0];
    const b = polygon[j] ?? [0, 0];
    if (nearEdge(p, a, b)) return true;
    if (a[1] > p.z !== b[1] > p.z && p.x < ((b[0] - a[0]) * (p.z - a[1])) / (b[1] - a[1]) + a[0])
      inside = !inside;
  }
  return inside;
}

export const blocked = (furniture: readonly Footprint[], p: PlanPoint) =>
  furniture.some((polygon) => inFootprint(p, polygon));
