import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { headroomAt, STANDING_HEADROOM } from './headroom';
import { HomeModel, insideOutline, LevelId, roofOf, type Point, type Wall } from './home-model';
import { modelUses } from './uses';

const home = HomeModel.parse(
  JSON.parse(readFileSync(new URL('../../../../data/homes/home.json', import.meta.url), 'utf8')),
);
const LEVEL = LevelId.parse('first-floor');
const LANDING = 'first-floor-landing';
const apartment = home.apartments.find((a) => a.levelIds.includes(LEVEL));
const levelRooms = home.rooms.filter((r) => r.levelId === LEVEL);
const rooms = levelRooms.filter((r) => r.apartmentId === apartment?.id);
const walls = home.walls.filter((w) => w.levelId === LEVEL);
const inner = walls.filter((w) => w.kind === 'interior');
const doors = modelUses(home).filter((u) => u.levelId === LEVEL && u.typeId === 'door.interior');
const xz = (p: Point): [number, number] => [p.x.value, p.z.value];
const headroom = (x: number, z: number) => headroomAt(home, LEVEL, x, z) ?? 0;

const area = (outline: Point[]) =>
  Math.abs(
    outline.reduce((sum, p, i) => {
      const [x1, z1] = xz(p);
      const [x2, z2] = xz(outline[(i + 1) % outline.length] ?? p);
      return sum + x1 * z2 - x2 * z1;
    }, 0),
  ) / 2;

const values = (item: unknown): unknown[] => {
  if (Array.isArray(item)) return item.flatMap(values);
  if (item === null || typeof item !== 'object') return [];
  if ('value' in item && 'source' in item) return [item];
  return Object.values(item).flatMap(values);
};

const samples = (path: [number, number][]) =>
  path.slice(1).flatMap(([x, z], i) => {
    const [px, pz] = path[i] ?? [x, z];
    const steps = Math.max(1, Math.ceil(Math.hypot(x - px, z - pz) / 0.1));
    return Array.from({ length: steps + 1 }, (_, k): [number, number] => [
      px + ((x - px) * k) / steps,
      pz + ((z - pz) * k) / steps,
    ]);
  });

const ARRIVAL: [number, number][] = [
  [2.09, -7.6],
  [2.09, -4.6],
  [10.6, -4.6],
  [11.8, -4.6],
];

const STANDING = { from: -8.15, to: -2.8 };

describe('Services and Infrastructure in the attic', () => {
  it('is a digital apartment of six rooms and a landing, every value designed', () => {
    expect(apartment?.kind).toBe('digital');
    expect(rooms.map((r) => r.name).sort()).toEqual([
      'Infra automation room',
      'Infra control room',
      'Infra landing',
      'Infra network room',
      'Infra operations room',
      'Infra server room',
      'Infra storage room',
    ]);
    const designed = [
      ...rooms,
      ...inner.filter((w) => w.apartmentId === apartment?.id),
      ...home.openings.filter((o) => o.id.startsWith('door-first-floor-')),
    ];
    for (const item of designed) {
      const sources = new Set(values(item).map((v) => (v as { source: string }).source));
      expect([...sources], JSON.stringify(item).slice(0, 60)).toEqual(['designed']);
    }
  });

  it('lands the shared stair in the stairwell, with a door from it onto the landing', () => {
    const stair = home.stairs?.find((s) => s.toLevelId === LEVEL);
    const top = stair?.path.at(-1);
    if (!top) throw new Error('no stair reaches the attic');
    const well = levelRooms.find((r) => r.id === 'first-floor-stairwell');
    expect(stair?.apartmentId).toBeUndefined();
    expect(well?.apartmentId).toBeUndefined();
    expect(well && insideOutline(top.x.value, top.z.value, well.outline)).toBe(true);
    const door = 'door-first-floor-landing-stairwell';
    expect(doors.find((d) => d.id === door)?.roomIds.sort()).toEqual([LANDING, well?.id].sort());
    expect(apartment?.entrances?.map((e) => [e.roomId, e.viaId])).toEqual([[LANDING, door]]);
  });

  it('reaches every room and the stairwell through doors from the landing', () => {
    const reached = new Set<string>([LANDING]);
    for (let grew = true; grew;) {
      grew = false;
      for (const { roomIds } of doors) {
        if (roomIds.length !== 2 || !roomIds.some((id) => reached.has(id))) continue;
        for (const id of roomIds) if (!reached.has(id)) grew = reached.add(id).size > 0;
      }
    }
    expect([...reached].sort()).toEqual(levelRooms.map((r) => r.id).sort());
    for (const door of doors) expect(door.hole?.width, door.id).toBeGreaterThanOrEqual(0.8);
  });

  it('keeps every room at 6 m² or more', () => {
    for (const room of rooms) expect(area(room.outline), room.id).toBeGreaterThanOrEqual(6);
  });

  it('gives the walking path from the stair to the control room standing headroom', () => {
    for (const [x, z] of samples(ARRIVAL)) {
      expect(headroom(x, z), `${x.toFixed(2)}, ${z.toFixed(2)}`).toBeGreaterThanOrEqual(
        STANDING_HEADROOM,
      );
      expect(levelRooms.some((r) => insideOutline(x, z, r.outline))).toBe(true);
    }
  });

  it('gives every door, and a step through it, standing headroom', () => {
    for (const door of home.openings.filter((o) => o.id.startsWith('door-first-floor-'))) {
      const wall = walls.find((w) => w.id === door.wallId);
      if (!wall) throw new Error(`${door.id} has no wall`);
      const [sx, sz] = xz(wall.start);
      const [ex, ez] = xz(wall.end);
      const length = Math.hypot(ex - sx, ez - sz);
      const [ux, uz] = [(ex - sx) / length, (ez - sz) / length];
      const t = door.offset.value + door.width.value / 2;
      const [cx, cz] = [sx + ux * t, sz + uz * t];
      for (const side of [-0.6, 0, 0.6]) {
        const [x, z] = [cx - uz * side, cz + ux * side];
        expect(headroom(x, z), door.id).toBeGreaterThanOrEqual(
          Math.max(STANDING_HEADROOM, door.height.value),
        );
      }
    }
  });

  it('keeps a standing band under the ridge, deep enough for racks in the server and operations rooms', () => {
    for (const x of [0.5, 6.7, 12.9]) {
      expect(headroom(x, STANDING.from)).toBeGreaterThanOrEqual(STANDING_HEADROOM);
      expect(headroom(x, STANDING.to)).toBeGreaterThanOrEqual(STANDING_HEADROOM);
      expect(headroom(x, STANDING.from - 0.1)).toBeLessThan(STANDING_HEADROOM);
      expect(headroom(x, STANDING.to + 0.1)).toBeLessThan(STANDING_HEADROOM);
    }
    for (const id of ['first-floor-server-room', 'first-floor-operations-room']) {
      const zs = (rooms.find((r) => r.id === id)?.outline ?? []).map((p) => p.z.value);
      expect(Math.max(...zs) - STANDING.from, id).toBeGreaterThanOrEqual(2.9);
    }
  });

  it('meets the outer walls beside their windows, never across one', () => {
    const outer = walls.filter((w) => w.kind === 'exterior');
    const along = (wall: Wall, [x, z]: [number, number]) => {
      const [sx, sz] = xz(wall.start);
      const [ex, ez] = xz(wall.end);
      const length = Math.hypot(ex - sx, ez - sz);
      const [ux, uz] = [(ex - sx) / length, (ez - sz) / length];
      const t = (x - sx) * ux + (z - sz) * uz;
      const off = Math.abs((x - sx) * -uz + (z - sz) * ux);
      return { t, near: off <= wall.thickness.value / 2 + 0.01 && t >= 0 && t <= length };
    };
    for (const wall of inner) {
      for (const end of [wall.start, wall.end]) {
        for (const o of outer) {
          const { t, near } = along(o, xz(end));
          if (!near) continue;
          for (const opening of home.openings.filter((item) => item.wallId === o.id)) {
            const clear = wall.thickness.value / 2 + 0.05;
            const from = opening.offset.value - clear;
            const to = opening.offset.value + opening.width.value + clear;
            expect(t <= from || t >= to, `${wall.id} meets ${opening.id}`).toBe(true);
          }
        }
      }
    }
  });

  it('runs no inner wall under a roof window', () => {
    const roof = roofOf(home.building);
    if (roof.type !== 'gable' || roof.ridgeAxis !== 'x')
      throw new Error('the roof is a gable along x');
    const xs = home.building.footprint.map((p) => p.x.value);
    const zs = home.building.footprint.map((p) => p.z.value);
    const run = Math.cos((roof.pitch.value * Math.PI) / 180);
    for (const w of roof.windows ?? []) {
      const x0 = Math.min(...xs) + w.offset.value;
      const edge = w.side === 'max' ? Math.max(...zs) : Math.min(...zs);
      const sign = w.side === 'max' ? -1 : 1;
      const za = edge + sign * w.fromEave.value * run;
      const zb = edge + sign * (w.fromEave.value + w.length.value) * run;
      const [bx0, bx1, bz0, bz1] = [x0, x0 + w.width.value, Math.min(za, zb), Math.max(za, zb)];
      for (const wall of inner) {
        const half = wall.thickness.value / 2;
        const [sx, sz] = xz(wall.start);
        const [ex, ez] = xz(wall.end);
        const hitsX = Math.max(sx, ex) + half > bx0 && Math.min(sx, ex) - half < bx1;
        const hitsZ = Math.max(sz, ez) + half > bz0 && Math.min(sz, ez) - half < bz1;
        expect(hitsX && hitsZ, `${wall.id} under ${w.id}`).toBe(false);
      }
    }
  });
});
