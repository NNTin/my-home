import type { Point, Room, RoomId, Wall, WallId } from './home-model';
import { alongWalls, dimensionOf, onWall, SLACK_M, vec, type Provenance } from './layout-geometry';
import { refuse, touch, type LayoutDraft } from './layout-move-wall';
import type { LayoutConsequence } from './layout-operations';
import {
  distanceToSegment,
  dot,
  length,
  pointInPolygon,
  scale,
  sub,
  type Vec2,
} from './plan-maths';

const ON_SIDE_M = 0.01;
const SAME_M = 0.001;

export interface SplitRoomInput {
  roomId: RoomId;
  from: { x: number; z: number };
  to: { x: number; z: number };
  newRoomId: RoomId;
  newRoomName: string;
  wallId: WallId;
  thickness: number;
  height?: number | undefined;
}

const near = (a: Vec2, b: Vec2) => length(sub(a, b)) <= ON_SIDE_M;
const pointAt = ([x, z]: Vec2, provenance: Provenance): Point => ({
  x: dimensionOf(x, provenance),
  z: dimensionOf(z, provenance),
});

function sideOf(points: readonly Vec2[], p: Vec2) {
  return points.findIndex(
    (a, i) => distanceToSegment(p, a, points[(i + 1) % points.length] ?? a) <= ON_SIDE_M,
  );
}

function alongSide(points: readonly Vec2[], from: Vec2, to: Vec2) {
  const span = length(sub(to, from));
  const along = scale(sub(to, from), 1 / (span || 1));
  const place = (p: Vec2) => {
    const r = sub(p, from);
    return { at: dot(r, along), off: Math.abs(r[0] * along[1] - r[1] * along[0]) };
  };
  return points.some((p, k) => {
    const [a, b] = [p, points[(k + 1) % points.length] ?? p].map(place);
    if (!a || !b || a.off > ON_SIDE_M || b.off > ON_SIDE_M) return false;
    return Math.min(Math.max(a.at, b.at), span) - Math.max(Math.min(a.at, b.at), 0) > ON_SIDE_M;
  });
}

function corners(from: number, to: number, count: number) {
  const picked: number[] = [];
  for (let k = (from + 1) % count; picked.length < count; k = (k + 1) % count) {
    picked.push(k);
    if (k === to) break;
  }
  return picked;
}

function area(points: readonly Vec2[]) {
  let twice = 0;
  points.forEach((p, i) => {
    const q = points[(i + 1) % points.length] ?? p;
    twice += p[0] * q[1] - q[0] * p[1];
  });
  return Math.abs(twice) / 2;
}

function tidy(outline: Point[]) {
  const deduped = outline.filter((p, i) => {
    const next = outline[(i + 1) % outline.length] ?? p;
    return length(sub(vec(next), vec(p))) > SAME_M;
  });
  return deduped.filter((p, i) => {
    const before = vec(deduped[(i - 1 + deduped.length) % deduped.length] ?? p);
    const after = vec(deduped[(i + 1) % deduped.length] ?? p);
    const here = vec(p);
    const [ax, az] = sub(here, before);
    const [bx, bz] = sub(after, here);
    return Math.abs(ax * bz - az * bx) > 1e-6 || ax * bx + az * bz < 0;
  });
}

function record(
  draft: LayoutDraft,
  index: number,
  consequence: Omit<LayoutConsequence, 'operation'>,
) {
  touch(draft, index, consequence.id);
  draft.consequences.push({ operation: index, ...consequence });
}

function heightNear(walls: readonly Wall[], p: Vec2) {
  const host = walls.find((wall) => onWall(p, wall));
  return host?.height.value ?? Math.max(2.4, ...walls.map(({ height }) => height.value));
}

function taken(draft: LayoutDraft, ids: readonly string[]) {
  const { model } = draft;
  const used = new Set<string>(
    [...model.rooms, ...model.walls, ...model.openings].map(({ id }) => id),
  );
  return ids.find((id) => used.has(id));
}

export function splitRoom(
  draft: LayoutDraft,
  op: SplitRoomInput,
  index: number,
  provenance: Provenance,
) {
  const room = draft.model.rooms.find(({ id }) => id === op.roomId);
  if (!room) return refuse(draft, index, op.roomId, `Unknown room "${op.roomId}"`);
  const clash = taken(draft, [op.newRoomId, op.wallId]);
  if (clash) return refuse(draft, index, clash, `"${clash}" is already in use`);
  const points = room.outline.map(vec);
  const from: Vec2 = [op.from.x, op.from.z];
  const to: Vec2 = [op.to.x, op.to.z];
  const i = sideOf(points, from);
  const j = sideOf(points, to);
  if (i < 0 || j < 0)
    return refuse(draft, index, room.id, `Both ends must lie on a side of room "${room.id}"`);
  const middle: Vec2 = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2];
  if (i === j || near(from, to) || !pointInPolygon(middle, points))
    return refuse(draft, index, room.id, `The split must run across room "${room.id}"`);
  if (alongSide(points, from, to))
    return refuse(draft, index, room.id, `The split runs along a side of room "${room.id}"`);
  const start = pointAt(from, provenance);
  const end = pointAt(to, provenance);
  const pick = (ks: number[]) => ks.flatMap((k) => room.outline[k] ?? []);
  const one = tidy([start, ...pick(corners(i, j, points.length)), end]);
  const two = tidy([end, ...pick(corners(j, i, points.length)), start]);
  const [kept, split] = area(one.map(vec)) >= area(two.map(vec)) ? [one, two] : [two, one];
  const level = draft.model.walls.filter(({ levelId }) => levelId === room.levelId);
  const wall: Wall = {
    id: op.wallId,
    levelId: room.levelId,
    ...(room.apartmentId ? { apartmentId: room.apartmentId } : {}),
    kind: 'interior',
    start,
    end,
    thickness: dimensionOf(op.thickness, provenance),
    height: dimensionOf(op.height ?? heightNear(level, from), provenance),
  };
  const added: Room = { ...room, id: op.newRoomId, name: op.newRoomName, outline: split };
  draft.model.rooms = [
    ...draft.model.rooms.map((r) => (r.id === room.id ? { ...room, outline: kept } : r)),
    added,
  ];
  draft.model.walls = [...draft.model.walls, wall];
  draft.reshaped.add(room.id).add(added.id);
  record(draft, index, {
    feature: 'room',
    id: room.id,
    effect: 'resized',
    message: `Room "${room.id}" is split`,
  });
  record(draft, index, {
    feature: 'room',
    id: added.id,
    effect: 'added',
    message: `Room "${added.id}" is split off "${room.id}"`,
  });
  record(draft, index, {
    feature: 'wall',
    id: wall.id,
    effect: 'added',
    message: `Wall "${wall.id}" divides them`,
  });
}

function beyond(wall: Wall, from: Vec2, to: Vec2) {
  const run = sub(to, from);
  const span = length(run);
  const along = (p: Vec2) => ((p[0] - from[0]) * run[0] + (p[1] - from[1]) * run[1]) / (span || 1);
  return [vec(wall.start), vec(wall.end)].some(
    (p) => along(p) < -SLACK_M || along(p) > span + SLACK_M,
  );
}

function sharedSide(a: readonly Vec2[], b: readonly Vec2[]) {
  for (const [i, p] of a.entries()) {
    const q = a[(i + 1) % a.length] ?? p;
    for (const [j, r] of b.entries()) {
      const s = b[(j + 1) % b.length] ?? r;
      if (near(p, s) && near(q, r)) return { i, j, from: p, to: q };
    }
  }
  return undefined;
}

export function mergeRooms(draft: LayoutDraft, roomIds: readonly [string, string], index: number) {
  const [first, second] = roomIds.map((id) => draft.model.rooms.find((room) => room.id === id));
  if (!first || !second)
    return refuse(draft, index, roomIds.join(' + '), `Unknown room in "${roomIds.join('", "')}"`);
  if (first.id === second.id || first.levelId !== second.levelId)
    return refuse(draft, index, first.id, 'Merge two different rooms on the same floor');
  const a = first.outline.map(vec);
  const b = second.outline.map(vec);
  const side = sharedSide(a, b);
  if (!side)
    return refuse(
      draft,
      index,
      first.id,
      `Rooms "${first.id}" and "${second.id}" must share a whole side`,
    );
  const along = draft.model.walls.filter(
    (wall) => wall.levelId === first.levelId && alongWalls(side.from, side.to, [wall]),
  );
  const fixed = along.find(({ kind }) => kind === 'exterior');
  if (fixed) return refuse(draft, index, fixed.id, `Wall "${fixed.id}" is an exterior wall`);
  const longer = along.find((wall) => beyond(wall, side.from, side.to));
  if (longer)
    return refuse(
      draft,
      index,
      longer.id,
      `Wall "${longer.id}" continues past the side "${first.id}" and "${second.id}" share; it cannot go with the merge`,
    );
  const ownA = corners(side.i, side.i, a.length).map((k) => first.outline[k]);
  const ownB = corners((side.j + 1) % b.length, side.j, b.length)
    .slice(0, -1)
    .map((k) => second.outline[k]);
  const outline = tidy([...ownA, ...ownB].filter((p): p is Point => p !== undefined));
  const removed = new Set(along.map(({ id }) => id));
  const gone = draft.model.openings.filter(({ wallId }) => removed.has(wallId));
  draft.model.rooms = draft.model.rooms
    .filter(({ id }) => id !== second.id)
    .map((room) => (room.id === first.id ? { ...first, outline } : room));
  draft.model.walls = draft.model.walls.filter(({ id }) => !removed.has(id));
  draft.reshaped.add(first.id);
  draft.model.openings = draft.model.openings.filter(({ wallId }) => !removed.has(wallId));
  record(draft, index, {
    feature: 'room',
    id: first.id,
    effect: 'resized',
    message: `Room "${first.id}" takes in "${second.id}"`,
  });
  record(draft, index, {
    feature: 'room',
    id: second.id,
    effect: 'removed',
    message: `Room "${second.id}" is merged into "${first.id}"`,
  });
  for (const id of removed)
    record(draft, index, {
      feature: 'wall',
      id,
      effect: 'removed',
      message: `Wall "${id}" between them is removed`,
    });
  for (const { id } of gone)
    record(draft, index, {
      feature: 'opening',
      id,
      effect: 'removed',
      message: `Opening "${id}" goes with its wall`,
    });
}
