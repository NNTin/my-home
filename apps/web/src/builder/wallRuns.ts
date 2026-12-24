import {
  pointInPolygon,
  type ResolvedFinish,
  type ResolvedWallFace,
  type RoomFinishes,
} from '@my-home/shared';
import { EPS } from '../geom/plan';
import type { Vec2 } from '../geom/types';
import type { FaceRun } from './faceTypes';

const FACE_PROBE = 0.05;
const CORNER_MIN = 0.01;
const STRETCH_MIN = 1e-3;

export interface RunRoom {
  id: string;
  levelId: string;
  outline: Vec2[];
  finishes: RoomFinishes;
  faces: readonly ResolvedWallFace[];
}

type Stretch = Pick<FaceRun, 'from' | 'to' | 'finish' | 'above'>;

export function faceStretches(
  from: number,
  to: number,
  base: ResolvedFinish,
  faces: readonly ResolvedWallFace[],
): Stretch[] {
  const parts: Stretch[] = [];
  let at = from;
  for (const face of [...faces].sort((a, b) => a.from - b.from)) {
    const [start, end] = [Math.max(face.from, at), Math.min(face.to, to)];
    if (end - start < STRETCH_MIN) continue;
    const gap = start - at > STRETCH_MIN;
    if (gap) parts.push({ from: at, to: start, finish: base });
    const next = to - end > STRETCH_MIN ? end : to;
    parts.push({
      from: gap ? start : at,
      to: next,
      finish: face.finish,
      ...(face.above && { above: face.above }),
    });
    at = next;
  }
  if (to - at > STRETCH_MIN) parts.push({ from: at, to, finish: base });
  return parts;
}

export interface WallRunsInput {
  wallId: string;
  start: Vec2;
  dir: Vec2;
  length: number;
  thickness: number;
  rooms: readonly RunRoom[];
  shell: (probe: Vec2) => ResolvedFinish;
}

function join(runs: FaceRun[], next: FaceRun) {
  const last = runs.at(-1);
  const same =
    last?.roomId === next.roomId && last?.finish === next.finish && last.above === next.above;
  if (last && same) last.to = next.to;
  else runs.push(next);
}

function sideRuns(wall: WallRunsInput, stops: readonly number[], side: 1 | -1) {
  const [[sx, sz], [dx, dz]] = [wall.start, wall.dir];
  const reach = side * (wall.thickness / 2 + FACE_PROBE);
  const faces: FaceRun[] = [];
  const rooms: FaceRun[] = [];
  stops.slice(1).forEach((to, i) => {
    const from = stops[i] ?? 0;
    const mid = (from + to) / 2;
    const probe: Vec2 = [sx + dx * mid - dz * reach, sz + dz * mid + dx * reach];
    const room = wall.rooms.find((r) => pointInPolygon(probe, r.outline));
    const finish = room ? room.finishes.walls : wall.shell(probe);
    const inRoom = room && { roomId: room.id };
    join(rooms, { from, to, ...inRoom, finish });
    const own = room?.faces.filter((f) => f.wallId === wall.wallId) ?? [];
    for (const part of faceStretches(from, to, finish, own)) join(faces, { ...part, ...inRoom });
  });
  return { faces, rooms };
}

export function wallRuns(wall: WallRunsInput) {
  const [[sx, sz], [dx, dz]] = [wall.start, wall.dir];
  const corners = wall.rooms
    .flatMap((r) => r.outline.map(([x, z]) => (x - sx) * dx + (z - sz) * dz))
    .filter((t) => t > CORNER_MIN && t < wall.length - CORNER_MIN)
    .sort((a, b) => a - b);
  const stops = [0, ...corners, wall.length].filter(
    (t, i, all) => i === 0 || t - (all[i - 1] ?? t) > EPS,
  );
  const [front, back] = [sideRuns(wall, stops, 1), sideRuns(wall, stops, -1)];
  const faces: Record<1 | -1, FaceRun[]> = { 1: front.faces, [-1]: back.faces };
  const rooms: Record<1 | -1, FaceRun[]> = { 1: front.rooms, [-1]: back.rooms };
  return { faces, rooms };
}
