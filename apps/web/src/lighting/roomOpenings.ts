import type { Box, Vec2 } from '../geom/types';
import { ROOM_BOUNDS_MARGIN, type RoomBounds } from '../graphics/roomBounds';

export interface OutlinedRoom {
  id: string;
  levelId: string;
  outline: readonly Vec2[];
  floor: number;
  ceiling: number;
}

export type LevelWall = Box & { levelId: string };

const EPS = 0.01;
const STEP = 0.05;
export const OPEN_LENGTH = 0.3;

function underWall(walls: readonly Box[], [x, z]: Vec2): boolean {
  return walls.some(({ center, size, rotationY }) => {
    const [dx, dz] = [x - center[0], z - center[2]];
    const [c, s] = [Math.cos(rotationY), Math.sin(rotationY)];
    return (
      Math.abs(c * dx - s * dz) <= size[0] / 2 + EPS &&
      Math.abs(s * dx + c * dz) <= size[2] / 2 + EPS
    );
  });
}

const edges = (outline: readonly Vec2[]): [Vec2, Vec2][] =>
  outline.map((corner, i) => [corner, outline[(i + 1) % outline.length] ?? corner]);

function shared([a, b]: [Vec2, Vec2], [c, d]: [Vec2, Vec2]): [Vec2, Vec2] | undefined {
  const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
  const length = Math.hypot(dx, dz);
  if (length < EPS) return undefined;
  const off = (p: Vec2) => Math.abs((p[0] - a[0]) * dz - (p[1] - a[1]) * dx) / length;
  if (off(c) > EPS || off(d) > EPS) return undefined;
  const along = (p: Vec2) => ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / length;
  const from = Math.max(0, Math.min(along(c), along(d)));
  const to = Math.min(length, Math.max(along(c), along(d)));
  if (to - from < EPS) return undefined;
  const at = (t: number): Vec2 => [a[0] + (dx * t) / length, a[1] + (dz * t) / length];
  return [at(from), at(to)];
}

export function openLength(a: OutlinedRoom, b: OutlinedRoom, walls: readonly LevelWall[]): number {
  if (a.levelId !== b.levelId) return 0;
  const level = walls.filter((w) => w.levelId === a.levelId);
  let open = 0;
  for (const edge of edges(a.outline))
    for (const other of edges(b.outline)) {
      const stretch = shared(edge, other);
      if (!stretch) continue;
      const [[x0, z0], [x1, z1]] = stretch;
      const steps = Math.max(1, Math.round(Math.hypot(x1 - x0, z1 - z0) / STEP));
      const step = Math.hypot(x1 - x0, z1 - z0) / steps;
      for (let i = 0; i < steps; i += 1) {
        const t = (i + 0.5) / steps;
        if (!underWall(level, [x0 + (x1 - x0) * t, z0 + (z1 - z0) * t])) open += step;
      }
    }
  return open;
}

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

export function openNeighbours(
  rooms: readonly OutlinedRoom[],
  walls: readonly LevelWall[],
): Map<string, string[]> {
  const open = new Map<string, string[]>();
  rooms.forEach((a, i) =>
    rooms.slice(i + 1).forEach((b) => {
      if (openLength(a, b, walls) < OPEN_LENGTH) return;
      open.set(a.id, [...(open.get(a.id) ?? []), b.id]);
      open.set(b.id, [...(open.get(b.id) ?? []), a.id]);
    }),
  );
  return open;
}

export function boundsOf(rooms: readonly OutlinedRoom[]): RoomBounds {
  const xs = rooms.flatMap((r) => r.outline.map(([x]) => x));
  const zs = rooms.flatMap((r) => r.outline.map(([, z]) => z));
  const m = ROOM_BOUNDS_MARGIN;
  return {
    low: [Math.min(...xs) - m, Math.min(...rooms.map((r) => r.floor)) - m, Math.min(...zs) - m],
    high: [Math.max(...xs) + m, Math.max(...rooms.map((r) => r.ceiling)) + m, Math.max(...zs) + m],
  };
}

export function roomBounds(
  room: OutlinedRoom & { open?: readonly string[] },
  rooms: readonly OutlinedRoom[],
): RoomBounds[] {
  const open = rooms.filter((r) => room.open?.includes(r.id));
  return open.length > 0 ? [boundsOf([room]), boundsOf(open)] : [boundsOf([room])];
}
