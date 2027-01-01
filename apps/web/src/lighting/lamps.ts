import type { HomeScene } from '../builder/buildHome';
import type { Vec2, Vec3 } from '../geom/types';
import type { Part, PieceEmitter } from '../catalog/types';
import type { Beam, RoomBounds } from '../graphics/roomBounds';
import { POOL_SIZE, SHADOW_LAMPS } from './lampCounts';
import { openNeighbours, roomBounds } from './roomOpenings';

export { POOL_SIZE, SHADOW_LAMPS };

export const poolSize = (phone: boolean): number => (phone ? POOL_SIZE.phone : POOL_SIZE.desktop);
export const shadowLamps = (phone: boolean): number =>
  phone ? SHADOW_LAMPS.phone : SHADOW_LAMPS.desktop;

export interface LampRoom {
  id: string;
  levelId: string;
  outline: Vec2[];
  floor: number;
  ceiling: number;
  open?: readonly string[];
}

export type RoomSpace = Pick<LampRoom, 'id' | 'outline' | 'floor' | 'ceiling'>;

export function lampRooms(
  scene: Pick<HomeScene, 'roomFloors' | 'levels'> & Partial<Pick<HomeScene, 'walls'>>,
): LampRoom[] {
  const rooms = scene.roomFloors.flatMap((f): LampRoom[] => {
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
  if (!scene.walls) return rooms;
  const open = openNeighbours(rooms, scene.walls);
  return rooms.map((room) => {
    const ids = open.get(room.id);
    return ids ? { ...room, open: ids } : room;
  });
}

export function insideLampOutline(outline: readonly Vec2[], x: number, z: number): boolean {
  let within = false;
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
    const [xi, zi] = outline[i]!;
    const [xj, zj] = outline[j]!;
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) within = !within;
  }
  return within;
}

export const roomAt = (rooms: readonly LampRoom[], [x, y, z]: Vec3): LampRoom | undefined =>
  rooms.find((r) => y >= r.floor && y <= r.ceiling && insideLampOutline(r.outline, x, z));

export interface Emitter {
  id: string;
  position: Vec3;
  color: string;
  intensity: number;
  range: number;
  beam?: Beam;
  roomId?: string;
  reaches?: readonly string[];
  outline?: readonly Vec2[];
  bounds?: readonly RoomBounds[];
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
        ...(e.beam && { beam: e.beam }),
        ...(room && {
          roomId: room.id,
          reaches: [room.id, ...(room.open ?? [])],
          outline: room.outline,
          bounds: roomBounds(room, rooms),
        }),
      };
    }),
  );
}

export function roomsSwitchedOn(
  emitters: readonly Emitter[],
  roomsOff: ReadonlySet<string>,
): Emitter[] {
  return emitters.filter((e) => e.roomId === undefined || !roomsOff.has(e.roomId));
}

export const ROOM_BIAS = 2;
export const FADE = 3;
export const STEEPEST = (1.5 * 2 * (1 + ROOM_BIAS)) / FADE;

function toSegment([ax, az]: Vec2, [bx, bz]: Vec2, x: number, z: number): number {
  const [dx, dz] = [bx - ax, bz - az];
  const along = ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1);
  const t = Math.min(1, Math.max(0, along));
  return Math.hypot(x - ax - dx * t, z - az - dz * t);
}

export function outsideBy(outline: readonly Vec2[], x: number, z: number): number {
  if (outline.length < 3 || insideLampOutline(outline, x, z)) return 0;
  return outline.reduce(
    (least, corner, i) =>
      Math.min(least, toSegment(corner, outline[(i + 1) % outline.length]!, x, z)),
    Infinity,
  );
}

export function priority(emitter: Emitter, [x, y, z]: Vec3): number {
  const [ex, ey, ez] = emitter.position;
  const away = emitter.outline ? outsideBy(emitter.outline, x, z) : 0;
  return Math.hypot(ex - x, ey - y, ez - z) + ROOM_BIAS * away;
}

const smooth = (t: number) => {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
};

export interface Lit {
  emitter: Emitter;
  share: number;
  seen: boolean;
}

let sight: (() => ReadonlySet<string> | undefined) | undefined;

export function seeRoomsBy(next: (() => ReadonlySet<string> | undefined) | undefined): void {
  sight = next;
}

export const roomsSeen = (): ReadonlySet<string> | undefined => sight?.();

export const lampSeen = (emitter: Emitter, seen: ReadonlySet<string> | undefined): boolean =>
  !seen || !emitter.roomId || (emitter.reaches ?? [emitter.roomId]).some((id) => seen.has(id));

export function litEmitters(
  emitters: readonly Emitter[],
  focus: Vec3,
  slots: number,
  seen?: ReadonlySet<string>,
): Lit[] {
  const ranked = emitters
    .map((emitter) => ({ emitter, key: priority(emitter, focus), seen: lampSeen(emitter, seen) }))
    .sort(
      (a, b) =>
        Number(b.seen) - Number(a.seen) || a.key - b.key || (a.emitter.id < b.emitter.id ? -1 : 1),
    );
  const left = ranked.slice(slots);
  const cut = (group: boolean) => left.find((r) => r.seen === group)?.key ?? Infinity;
  const [seenCut, unseenCut] = [cut(true), cut(false)];
  return ranked.slice(0, slots).map(({ emitter, key, seen: shown }) => ({
    emitter,
    share: smooth(((shown ? seenCut : unseenCut) - key) / FADE),
    seen: shown,
  }));
}

export function assignPool(
  previous: readonly (string | undefined)[],
  wanted: readonly Emitter[],
  shadowSlots = 0,
  shadowless: ReadonlySet<string> = new Set(),
): (string | undefined)[] {
  const wantedIds = new Set(wanted.map((e) => e.id));
  const keeps = (id: string | undefined, slot: number) =>
    id !== undefined && wantedIds.has(id) && !(slot < shadowSlots && shadowless.has(id));
  const next = previous.map((id, slot) => (keeps(id, slot) ? id : undefined));
  const held = new Set(next);
  for (const emitter of wanted) {
    if (held.has(emitter.id)) continue;
    const free = next.indexOf(undefined, shadowless.has(emitter.id) ? shadowSlots : 0);
    if (free >= 0) next[free] = emitter.id;
  }
  return next;
}

const dark = new WeakMap<readonly Part[], Part[]>();

function unlitParts(parts: readonly Part[]): Part[] {
  const found = dark.get(parts);
  if (found) return found;
  const unlit = parts.map((part) => {
    if (!part.material?.lamp) return part;
    const material = { ...part.material };
    delete material.glow;
    return { ...part, material };
  });
  dark.set(parts, unlit);
  return unlit;
}

export function lampsShown<T extends EmitterSource & { parts: readonly Part[] }>(
  items: readonly T[],
  rooms: readonly LampRoom[],
  roomsOff: ReadonlySet<string>,
): readonly T[] {
  if (roomsOff.size === 0) return items;
  return items.map((item) => {
    const off = sceneEmitters([item], rooms).some(
      (e) => e.roomId !== undefined && roomsOff.has(e.roomId),
    );
    return off ? { ...item, parts: unlitParts(item.parts) } : item;
  });
}
