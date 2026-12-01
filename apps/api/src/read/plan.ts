import {
  ceilingHeightAt,
  finishes,
  insideOutline,
  openingTouchesRoom,
  outlineArea,
  outlineBounds,
  outlinePerimeter,
  wallLength,
  type FinishUse,
  type HomeModel,
} from '@my-home/shared';
import type { OpeningKind, OtherSide, RoomSummary } from './shapes';

type Room = HomeModel['rooms'][number];
type Wall = HomeModel['walls'][number];
type Opening = HomeModel['openings'][number];

const REACH_TOLERANCE_M = 0.011;
const PARALLEL_TOLERANCE = 0.01;
const MIN_STRETCH_M = 0.05;
const CEILING_STEP_M = 0.1;

export const metres = (value: number) => Math.round(value * 100) / 100 || 0;
export const degrees = (radians: number) => Math.round(((radians * 180) / Math.PI) * 10) / 10 || 0;

export const openingKind = (opening: Pick<Opening, 'type'>): OpeningKind =>
  opening.type === 'window' ? 'window' : 'door';

export interface WallAlongRoom {
  wall: Wall;
  length: number;
  fullLength: number;
  otherSide: OtherSide;
}

export interface OpeningOfRoom {
  opening: Opening;
  wall: Wall;
  otherSide: OtherSide;
}

export interface Plan {
  roomSummary(room: Room): RoomSummary;
  wallsOf(room: Room): WallAlongRoom[];
  openingsOf(room: Room): OpeningOfRoom[];
  roomsOfOpening(opening: Opening): string[];
  wallOf(opening: Opening): Wall | undefined;
  floorArea(rooms: Room[]): number;
}

type Interval = [from: number, to: number];

function merged(intervals: Interval[]): Interval[] {
  const sorted = [...intervals].sort((a, b) => a[0] - b[0]);
  const out: Interval[] = [];
  for (const [from, to] of sorted) {
    const last = out.at(-1);
    if (last && from <= last[1]) last[1] = Math.max(last[1], to);
    else out.push([from, to]);
  }
  return out;
}

const lengthOf = (intervals: Interval[]) => intervals.reduce((sum, [a, b]) => sum + b - a, 0);

const overlap = (one: Interval[], other: Interval[]) =>
  one.reduce(
    (sum, [a, b]) =>
      sum + other.reduce((s, [c, d]) => s + Math.max(0, Math.min(b, d) - Math.max(a, c)), 0),
    0,
  );

function ceilingRange(model: HomeModel, room: Room): { lowest: number; highest: number } {
  const level = model.levels.find((l) => l.id === room.levelId);
  const full = level?.height.value ?? 0;
  const lowered = (model.ceilings ?? []).filter((c) => c.levelId === room.levelId);
  if (lowered.length === 0) return { lowest: full, highest: full };
  const bounds = outlineBounds(room.outline);
  let [lowest, highest] = [Infinity, -Infinity];
  for (let x = bounds.minX + CEILING_STEP_M / 2; x < bounds.maxX; x += CEILING_STEP_M) {
    for (let z = bounds.minZ + CEILING_STEP_M / 2; z < bounds.maxZ; z += CEILING_STEP_M) {
      if (!insideOutline(x, z, room.outline)) continue;
      const height = ceilingHeightAt(model, room.levelId, x, z) ?? full;
      lowest = Math.min(lowest, height);
      highest = Math.max(highest, height);
    }
  }
  return Number.isFinite(lowest) ? { lowest, highest } : { lowest: full, highest: full };
}

const finishName = (use: FinishUse | undefined) =>
  use ? (finishes.get(use.finish)?.name ?? use.finish) : null;

export function planOf(model: HomeModel): Plan {
  const walls = new Map(model.walls.map((w) => [w.id, w]));
  const roomsOfLevel = (levelId: string) => model.rooms.filter((r) => r.levelId === levelId);

  const along = new Map<string, Map<string, Interval[]>>();
  const alongOf = (wall: Wall) => {
    let byRoom = along.get(wall.id);
    if (byRoom) return byRoom;
    byRoom = new Map();
    const length = wallLength(wall);
    const [sx, sz] = [wall.start.x.value, wall.start.z.value];
    const [ux, uz] = [(wall.end.x.value - sx) / length, (wall.end.z.value - sz) / length];
    const reach = wall.thickness.value / 2 + REACH_TOLERANCE_M;
    for (const room of roomsOfLevel(wall.levelId)) {
      const intervals: Interval[] = [];
      room.outline.forEach((a, i) => {
        const b = room.outline[(i + 1) % room.outline.length]!;
        const [ax, az, bx, bz] = [a.x.value - sx, a.z.value - sz, b.x.value - sx, b.z.value - sz];
        const edge = Math.hypot(bx - ax, bz - az);
        if (edge === 0) return;
        if (Math.abs(ux * (bz - az) - uz * (bx - ax)) / edge > PARALLEL_TOLERANCE) return;
        if (Math.abs(ux * az - uz * ax) > reach) return;
        const [ta, tb] = [ux * ax + uz * az, ux * bx + uz * bz];
        const [from, to] = [Math.max(0, Math.min(ta, tb)), Math.min(length, Math.max(ta, tb))];
        if (to > from) intervals.push([from, to]);
      });
      if (intervals.length > 0) byRoom.set(room.id, merged(intervals));
    }
    along.set(wall.id, byRoom);
    return byRoom;
  };

  const roomsOfOpening = (opening: Opening) => {
    const wall = walls.get(opening.wallId);
    if (!wall) return [];
    return model.rooms.filter((r) => openingTouchesRoom(opening, wall, r)).map((r) => r.id);
  };

  return {
    roomSummary(room) {
      const bounds = outlineBounds(room.outline);
      const ceiling = ceilingRange(model, room);
      return {
        id: room.id,
        name: room.name,
        levelId: room.levelId,
        apartmentId: room.apartmentId ?? null,
        floorArea: metres(outlineArea(room.outline)),
        perimeter: metres(outlinePerimeter(room.outline)),
        bounds: { width: metres(bounds.width), depth: metres(bounds.depth) },
        ceilingHeight: { lowest: metres(ceiling.lowest), highest: metres(ceiling.highest) },
        finishes: {
          floor: finishName(room.finishes?.floor),
          walls: finishName(room.finishes?.walls),
          ceiling: finishName(room.finishes?.ceiling),
        },
      };
    },

    wallsOf(room) {
      const found: WallAlongRoom[] = [];
      for (const wall of model.walls) {
        if (wall.levelId !== room.levelId) continue;
        const byRoom = alongOf(wall);
        const own = byRoom.get(room.id);
        if (!own) continue;
        const length = lengthOf(own);
        if (length <= wall.thickness.value) continue;
        const roomIds = [...byRoom]
          .filter(([id, other]) => id !== room.id && overlap(own, other) >= MIN_STRETCH_M)
          .map(([id]) => id);
        found.push({
          wall,
          length,
          fullLength: wallLength(wall),
          otherSide: { outside: wall.kind === 'exterior', roomIds },
        });
      }
      return found;
    },

    openingsOf(room) {
      const found: OpeningOfRoom[] = [];
      for (const opening of model.openings) {
        const wall = walls.get(opening.wallId);
        if (!wall || !openingTouchesRoom(opening, wall, room)) continue;
        found.push({
          opening,
          wall,
          otherSide: {
            outside: wall.kind === 'exterior',
            roomIds: roomsOfOpening(opening).filter((id) => id !== room.id),
          },
        });
      }
      return found;
    },

    roomsOfOpening,
    wallOf: (opening) => walls.get(opening.wallId),
    floorArea: (rooms) => metres(rooms.reduce((sum, r) => sum + outlineArea(r.outline), 0)),
  };
}
