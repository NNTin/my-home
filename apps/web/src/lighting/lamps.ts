import type { HomeScene } from '../builder/buildHome';
import type { Vec2, Vec3 } from '../geom/types';
import type { PieceEmitter } from '../catalog/types';

export const POOL_SIZE = { phone: 6, desktop: 12 } as const;
export const SHADOW_LAMPS = { phone: 0, desktop: 4 } as const;

export const poolSize = (phone: boolean): number => (phone ? POOL_SIZE.phone : POOL_SIZE.desktop);
export const shadowLamps = (phone: boolean): number =>
  phone ? SHADOW_LAMPS.phone : SHADOW_LAMPS.desktop;

export interface LampRoom {
  id: string;
  levelId: string;
  outline: Vec2[];
  floor: number;
  ceiling: number;
}

export function lampRooms(scene: Pick<HomeScene, 'roomFloors' | 'levels'>): LampRoom[] {
  return scene.roomFloors.flatMap((f) => {
    const level = scene.levels.find((l) => l.id === f.levelId);
    if (!level) return [];
    return [
      {
        id: f.roomId,
        levelId: f.levelId,
        outline: f.outline,
        floor: level.elevation,
        ceiling: level.elevation + level.height,
      },
    ];
  });
}

function inside(outline: Vec2[], x: number, z: number): boolean {
  let within = false;
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
    const [xi, zi] = outline[i]!;
    const [xj, zj] = outline[j]!;
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) within = !within;
  }
  return within;
}

export const roomAt = (rooms: readonly LampRoom[], [x, y, z]: Vec3): LampRoom | undefined =>
  rooms.find((r) => y >= r.floor && y <= r.ceiling && inside(r.outline, x, z));

export interface Emitter {
  id: string;
  position: Vec3;
  color: string;
  intensity: number;
  range: number;
  roomId?: string;
}

export function roomRange(position: Vec3, range: number, room: LampRoom | undefined): number {
  if (!room) return range;
  const [x, y, z] = position;
  let farthest = 0;
  for (const [cx, cz] of room.outline)
    for (const cy of [room.floor, room.ceiling])
      farthest = Math.max(farthest, Math.hypot(cx - x, cy - y, cz - z));
  return Math.min(range, farthest);
}

export interface EmitterSource {
  id: string;
  position: Vec3;
  rotationY: number;
  emitters?: readonly PieceEmitter[];
  roomId?: string;
}

export function sceneEmitters(
  items: readonly EmitterSource[],
  rooms: readonly LampRoom[],
): Emitter[] {
  return items.flatMap((item) =>
    (item.emitters ?? []).map((e, index): Emitter => {
      const cos = Math.cos(item.rotationY);
      const sin = Math.sin(item.rotationY);
      const [x, y, z] = e.position;
      const position: Vec3 = [
        item.position[0] + x * cos + z * sin,
        item.position[1] + y,
        item.position[2] - x * sin + z * cos,
      ];
      const room = rooms.find((r) => r.id === item.roomId) ?? roomAt(rooms, position);
      return {
        id: index === 0 ? item.id : `${item.id}#${index}`,
        position,
        color: e.color,
        intensity: e.intensity,
        range: roomRange(position, e.range, room),
        ...(room && { roomId: room.id }),
      };
    }),
  );
}

const distance2 = (a: Vec3, b: Vec3) =>
  (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;

export function nearest(emitters: readonly Emitter[], focus: Vec3): Emitter[] {
  return [...emitters].sort(
    (a, b) => distance2(a.position, focus) - distance2(b.position, focus) || (a.id < b.id ? -1 : 1),
  );
}

export function assignPool(
  previous: readonly (string | undefined)[],
  emitters: readonly Emitter[],
  focus: Vec3,
  inSight: (emitter: Emitter) => boolean,
): (string | undefined)[] {
  const byId = new Map(emitters.map((e) => [e.id, e]));
  const wanted = nearest(emitters, focus).slice(0, previous.length);
  const wantedIds = new Set(wanted.map((e) => e.id));
  const next = previous.map((id) => {
    const emitter = id === undefined ? undefined : byId.get(id);
    if (!emitter) return undefined;
    return wantedIds.has(emitter.id) || inSight(emitter) ? emitter.id : undefined;
  });
  const held = new Set(next);
  for (const emitter of wanted) {
    if (held.has(emitter.id)) continue;
    const free = next.indexOf(undefined);
    if (free < 0) break;
    next[free] = emitter.id;
  }
  return next;
}
