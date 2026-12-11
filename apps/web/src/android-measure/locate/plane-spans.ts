import { rotate } from '@my-home/shared';
import { toHome, type PlanTransform } from './frame';
import type { PlanPoint } from './match';
import type { Feature } from './walk-evidence-features';

type Vec3 = [number, number, number];

export interface PlaneLine {
  kind: 'plane';
  id: number;
  origin: Vec3;
  normal: Vec3;
  polygon: Vec3[];
}

export type PlaneEvent = (PlaneLine | { kind: 'plane-gone'; id: number }) & { t: number };

interface Update {
  t: number;
  origin: Vec3;
  normal: Vec3;
  polygon: Vec3[];
}

export interface PlaneTrack {
  id: number;
  updates: Update[];
  goneAt: number | null;
}

export interface PlaneReading {
  id: number;
  fromMs: number;
  toMs: number;
  gone: boolean;
  updates: number;
  widthM: number;
  heightM: number;
  spreadM: number;
  centre: Vec3;
  toward: Vec3;
  wall: { key: string; exterior: boolean; offsetM: number } | null;
}

export interface Sight {
  plan: PlanTransform | null;
  camera: Vec3;
}

export interface PlaneSpan {
  room: string;
  faces: [string, string];
  planes: [number, number];
  modelM: number;
  measuredM: number;
}

const MATCH_COS = Math.cos((15 * Math.PI) / 180);
const MATCH_REACH_M = 0.4;
const MATCH_BEYOND_M = 0.3;
const FACING_COS = -Math.cos((10 * Math.PI) / 180);
const INTO_ROOM_M = 0.2;

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const minus = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const range = (values: readonly number[]) =>
  values.length ? Math.max(...values) - Math.min(...values) : 0;

export function planeTracks(events: readonly PlaneEvent[]): PlaneTrack[] {
  const tracks = new Map<number, PlaneTrack>();
  for (const event of events) {
    const track = tracks.get(event.id) ?? { id: event.id, updates: [], goneAt: null };
    tracks.set(event.id, track);
    if (event.kind === 'plane-gone') track.goneAt = event.t;
    else
      track.updates.push({
        t: event.t,
        origin: event.origin,
        normal: event.normal,
        polygon: event.polygon,
      });
  }
  return [...tracks.values()].filter(({ updates }) => updates.length > 0);
}

function centre(polygon: readonly Vec3[]): Vec3 {
  const sum = polygon.reduce<Vec3>((s, p) => [s[0] + p[0], s[1] + p[1], s[2] + p[2]], [0, 0, 0]);
  const n = polygon.length || 1;
  return [sum[0] / n, sum[1] / n, sum[2] / n];
}

const last = (track: PlaneTrack) => track.updates[track.updates.length - 1];

function wallOf(
  at: Vec3,
  toward: Vec3,
  plan: PlanTransform,
  faces: readonly Feature[],
): PlaneReading['wall'] {
  const p = toHome(plan, at[0], 0, at[2]);
  const [nx, nz] = rotate([toward[0], toward[2]], plan.yaw);
  let best: PlaneReading['wall'] = null;
  for (const face of faces) {
    if (face.kind !== 'face' || nx * face.n.x + nz * face.n.z < MATCH_COS) continue;
    const dx = p.x - face.a.x;
    const dz = p.z - face.a.z;
    const along = dx * face.d.x + dz * face.d.z;
    const offsetM = dx * face.n.x + dz * face.n.z;
    if (along < -MATCH_BEYOND_M || along > face.length + MATCH_BEYOND_M) continue;
    if (Math.abs(offsetM) > MATCH_REACH_M || (best && Math.abs(best.offsetM) <= Math.abs(offsetM)))
      continue;
    best = { key: face.key, exterior: face.exterior, offsetM };
  }
  return best;
}

export function readPlanes(
  tracks: readonly PlaneTrack[],
  faces: readonly Feature[],
  sightAt: (t: number) => Sight | null,
): PlaneReading[] {
  return tracks.flatMap((track) => {
    const final = last(track);
    const first = track.updates[0];
    const sight = final && sightAt(final.t);
    const found = first && sightAt(first.t);
    if (!final || !first || !sight || !found) return [];
    const middle = centre(final.polygon);
    const flip = dot(final.normal, minus(found.camera, middle)) < 0 ? -1 : 1;
    const toward: Vec3 = [final.normal[0] * flip, final.normal[1] * flip, final.normal[2] * flip];
    const along: Vec3 = [-toward[2], 0, toward[0]];
    const length = Math.hypot(along[0], along[2]) || 1;
    return [
      {
        id: track.id,
        fromMs: first.t,
        toMs: track.goneAt ?? final.t,
        gone: track.goneAt !== null,
        updates: track.updates.length,
        widthM: range(final.polygon.map((p) => dot(p, along) / length)),
        heightM: range(final.polygon.map((p) => p[1])),
        spreadM: range(track.updates.map((u) => dot(u.normal, minus(middle, u.origin)))),
        centre: middle,
        toward,
        wall: sight.plan ? wallOf(middle, toward, sight.plan, faces) : null,
      },
    ];
  });
}

function between(a: PlaneReading, b: PlaneReading): number | null {
  if (dot(a.toward, b.toward) > FACING_COS) return null;
  return (dot(a.toward, minus(b.centre, a.centre)) + dot(b.toward, minus(a.centre, b.centre))) / 2;
}

export function planeSpans(
  readings: readonly PlaneReading[],
  faces: readonly Feature[],
  roomOf: (point: PlanPoint) => string | null,
): PlaneSpan[] {
  const faceOf = (key: string | undefined) => faces.find((face) => face.key === key);
  const roomBefore = (face: Feature) =>
    roomOf({
      x: face.a.x + face.d.x * (face.length / 2) + face.n.x * INTO_ROOM_M,
      z: face.a.z + face.d.z * (face.length / 2) + face.n.z * INTO_ROOM_M,
    });
  const spans: PlaneSpan[] = [];
  readings.forEach((a, i) => {
    for (const b of readings.slice(i + 1)) {
      const fa = faceOf(a.wall?.key);
      const fb = faceOf(b.wall?.key);
      if (!fa || !fb || fa.n.x * fb.n.x + fa.n.z * fb.n.z > FACING_COS) continue;
      const room = roomBefore(fa);
      const measuredM = between(a, b);
      const modelM = (fb.a.x - fa.a.x) * fa.n.x + (fb.a.z - fa.a.z) * fa.n.z;
      if (!room || room !== roomBefore(fb) || measuredM === null || modelM <= 0) continue;
      spans.push({ room, faces: [fa.key, fb.key], planes: [a.id, b.id], modelM, measuredM });
    }
  });
  return spans;
}

const seconds = (ms: number) => (ms / 1000).toFixed(1);
const cm = (metres: number) => `${metres >= 0 ? '+' : ''}${(metres * 100).toFixed(1)}`;

export function planesMarkdown(readings: readonly PlaneReading[], spans: readonly PlaneSpan[]) {
  if (!readings.length) return '## Wall planes\n\nThis recording holds no detected wall planes.';
  const matched = readings.filter(({ wall }) => wall);
  return [
    '## Wall planes',
    '',
    `${readings.length} vertical planes recorded, ${readings.filter(({ gone }) => !gone).length} still there at the end, ${matched.length} matched to a wall face.`,
    '',
    '| Plane | Seen | Updates | Width × height (m) | Position spread (cm) | Wall face | Offset (cm) |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    ...readings.map(
      (r) =>
        `| ${r.id} | ${seconds(r.fromMs)}–${seconds(r.toMs)} s${r.gone ? ', gone' : ''} | ${r.updates} | ${r.widthM.toFixed(2)} × ${r.heightM.toFixed(2)} | ${(r.spreadM * 100).toFixed(1)} | ${r.wall ? `\`${r.wall.key}\`${r.wall.exterior ? ' (exterior)' : ''}` : '–'} | ${r.wall ? cm(r.wall.offsetM) : '–'} |`,
    ),
    '',
    '### Room widths between opposite planes',
    '',
    ...(spans.length
      ? [
          '| Room | Wall faces | Planes | Model (m) | Planes (m) | Difference (cm) |',
          '| --- | --- | --- | --- | --- | --- |',
          ...spans.map(
            (s) =>
              `| ${s.room} | \`${s.faces[0]}\` ↔ \`${s.faces[1]}\` | ${s.planes[0]} ↔ ${s.planes[1]} | ${s.modelM.toFixed(3)} | ${s.measuredM.toFixed(3)} | ${cm(s.measuredM - s.modelM)} |`,
          ),
        ]
      : ['No two matched planes face each other across one room.']),
  ].join('\n');
}
