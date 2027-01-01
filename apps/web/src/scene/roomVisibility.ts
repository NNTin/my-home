import type { HomeScene } from '../builder/buildHome';
import type { Vec2, Vec3 } from '../geom/types';
import { insideLampOutline, lampRooms, outsideBy, type LampRoom } from '../lighting/lamps';
import {
  edges,
  shared,
  STEP,
  underWall,
  type LevelWall,
  type OutlinedRoom,
} from '../lighting/roomOpenings';
import { outsideOf, type HalfSpace, type Point } from '../lighting/viewRegion';

export const NEAR_ROOM = 0.6;

export function openSpans(
  a: OutlinedRoom,
  b: OutlinedRoom,
  walls: readonly LevelWall[],
): [Vec2, Vec2][] {
  if (a.levelId !== b.levelId) return [];
  const level = walls.filter((w) => w.levelId === a.levelId);
  const spans: [Vec2, Vec2][] = [];
  for (const edge of edges(a.outline))
    for (const other of edges(b.outline)) {
      const stretch = shared(edge, other);
      if (!stretch) continue;
      const [[x0, z0], [x1, z1]] = stretch;
      const steps = Math.max(1, Math.round(Math.hypot(x1 - x0, z1 - z0) / STEP));
      const point = (t: number): Vec2 => [x0 + (x1 - x0) * t, z0 + (z1 - z0) * t];
      let from: number | undefined;
      for (let i = 0; i <= steps; i += 1) {
        const open = i < steps && !underWall(level, point((i + 0.5) / steps));
        if (open && from === undefined) from = i;
        if (!open && from !== undefined) {
          spans.push([point(from / steps), point(i / steps)]);
          from = undefined;
        }
      }
    }
  return spans;
}

export interface Portal {
  rooms: readonly [string, string];
  corners: readonly Point[];
}

export interface Outlook {
  roomIds: readonly string[];
  corners: readonly Point[];
}

export interface VisibilityRooms {
  rooms: readonly LampRoom[];
  portals: readonly Portal[];
  windows: readonly Outlook[];
  stairs: readonly (readonly string[])[];
}

type Scene = Pick<HomeScene, 'roomFloors' | 'levels' | 'walls' | 'openings' | 'stairs'>;

function portalsOf(rooms: readonly LampRoom[], scene: Scene): Portal[] {
  const byId = new Map(rooms.map((r) => [r.id, r]));
  return rooms.flatMap((a) =>
    (a.open ?? []).flatMap((id) => {
      const b = byId.get(id);
      if (!b || a.id > b.id) return [];
      return openSpans(a, b, scene.walls).map(([[x0, z0], [x1, z1]]): Portal => ({
        rooms: [a.id, b.id],
        corners: [
          [x0, a.floor, z0],
          [x1, a.floor, z1],
          [x1, a.ceiling, z1],
          [x0, a.ceiling, z0],
        ],
      }));
    }),
  );
}

const OPENING_REACH = 0.6;

function openingsOf(
  rooms: readonly LampRoom[],
  scene: Scene,
): { portals: Portal[]; windows: Outlook[] } {
  const exterior = new Set(scene.walls.filter((w) => w.kind === 'exterior').map((w) => w.wallId));
  const portals: Portal[] = [];
  const windows: Outlook[] = [];
  for (const o of scene.openings) {
    const [x, y, z] = o.center;
    const roomIds = rooms
      .filter((r) => r.levelId === o.levelId && outsideBy(r.outline, x, z) <= OPENING_REACH)
      .map((r) => r.id);
    const [c, s] = [Math.cos(o.rotationY), Math.sin(o.rotationY)];
    const [w, h] = [o.size[0] / 2, o.size[1] / 2];
    const at = (u: number, v: number): Point => [x + c * u, y + v, z - s * u];
    const corners = [at(-w, -h), at(w, -h), at(w, h), at(-w, h)];
    if (exterior.has(o.wallId)) {
      if (roomIds.length > 0) windows.push({ roomIds, corners });
      continue;
    }
    roomIds.forEach((a, i) =>
      roomIds.slice(i + 1).forEach((b) => portals.push({ rooms: [a, b], corners })),
    );
  }
  return { portals, windows };
}

function stairsOf(rooms: readonly LampRoom[], scene: Scene): string[][] {
  const groups: Set<string>[] = [];
  for (const stair of scene.stairs) {
    const levels = new Set([stair.levelId, stair.toLevelId]);
    const touched = new Set(
      rooms
        .filter(
          (r) =>
            levels.has(r.levelId) &&
            stair.steps.some(({ center: [x, , z] }) => insideLampOutline(r.outline, x, z)),
        )
        .map((r) => r.id),
    );
    if (touched.size === 0) continue;
    const joined = groups.filter((g) => [...g].some((id) => touched.has(id)));
    const group = new Set([...touched, ...joined.flatMap((g) => [...g])]);
    groups.splice(0, groups.length, ...groups.filter((g) => !joined.includes(g)), group);
  }
  return groups.map((g) => [...g].sort());
}

export function visibilityRooms(scene: Scene): VisibilityRooms {
  const rooms = lampRooms(scene);
  const openings = openingsOf(rooms, scene);
  return {
    rooms,
    portals: [...portalsOf(rooms, scene), ...openings.portals],
    windows: openings.windows,
    stairs: stairsOf(rooms, scene),
  };
}

const nearEye = (room: LampRoom, [x, y, z]: Vec3) =>
  y >= room.floor - NEAR_ROOM &&
  y <= room.ceiling + NEAR_ROOM &&
  outsideBy(room.outline, x, z) <= NEAR_ROOM;

const neighbours = new WeakMap<VisibilityRooms, Map<string, string[]>>();

function neighboursOf(v: VisibilityRooms): Map<string, string[]> {
  let open = neighbours.get(v);
  if (open) return open;
  open = new Map();
  for (const {
    rooms: [a, b],
  } of v.portals) {
    open.set(a, [...(open.get(a) ?? []), b]);
    open.set(b, [...(open.get(b) ?? []), a]);
  }
  neighbours.set(v, open);
  return open;
}

interface Search {
  v: VisibilityRooms;
  seen: Set<string>;
  inView: (corners: readonly Point[]) => boolean;
  outside: boolean;
  stairs: Set<readonly string[]>;
}

function added(seen: Set<string>, ids: readonly string[]): boolean {
  const before = seen.size;
  for (const id of ids) seen.add(id);
  return seen.size > before;
}

const throughPortals = (s: Search): boolean =>
  added(
    s.seen,
    s.v.portals
      .filter(({ rooms: [a, b], corners }) => s.seen.has(a) !== s.seen.has(b) && s.inView(corners))
      .map(({ rooms: [a, b] }) => (s.seen.has(a) ? b : a)),
  );

function throughOutlooks(s: Search): boolean {
  s.outside ||= s.v.windows.some(
    (o) => o.roomIds.some((id) => s.seen.has(id)) && s.inView(o.corners),
  );
  if (!s.outside) return false;
  return added(
    s.seen,
    s.v.windows.filter((o) => s.inView(o.corners)).flatMap((o) => o.roomIds),
  );
}

function alongStairs(s: Search): boolean {
  const reached = s.v.stairs.filter(
    (stair) => !s.stairs.has(stair) && stair.some((id) => s.seen.has(id)),
  );
  for (const stair of reached) s.stairs.add(stair);
  const open = neighboursOf(s.v);
  return added(
    s.seen,
    reached.flatMap((stair) => [...stair, ...stair.flatMap((id) => open.get(id) ?? [])]),
  );
}

const insideAny = (v: VisibilityRooms, [x, y, z]: Vec3) =>
  v.rooms.some((r) => y >= r.floor && y <= r.ceiling && insideLampOutline(r.outline, x, z));

export function visibleRooms(
  v: VisibilityRooms,
  eye: Vec3,
  planes: readonly HalfSpace[],
): ReadonlySet<string> | undefined {
  if (!insideAny(v, eye)) return undefined;
  const search: Search = {
    v,
    seen: new Set(v.rooms.filter((r) => nearEye(r, eye)).map((r) => r.id)),
    inView: (corners) => !outsideOf(planes, corners),
    outside: false,
    stairs: new Set(),
  };
  while ([throughPortals(search), throughOutlooks(search), alongStairs(search)].some(Boolean));
  return search.seen;
}
