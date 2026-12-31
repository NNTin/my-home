import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { roomFinishUses } from './finish-defaults';
import { HomeModel, LevelId, type Point, type Wall } from './home-model';
import { modelUses } from './uses';

const raw = () =>
  JSON.parse(
    readFileSync(new URL('../../../../data/homes/home.json', import.meta.url), 'utf8'),
  ) as {
    rooms: { id: string; apartmentId?: string; finishes?: unknown }[];
    apartments: { id: string; kind?: string }[];
  };
const home = HomeModel.parse(raw());
const LEVEL = LevelId.parse('ground-floor');
const RECEPTION = 'ground-floor-reception';
const apartment = home.apartments.find((a) => a.levelIds.includes(LEVEL));
const levelRooms = home.rooms.filter((r) => r.levelId === LEVEL);
const rooms = levelRooms.filter((r) => r.apartmentId === apartment?.id);
const walls = home.walls.filter((w) => w.levelId === LEVEL);
const xz = (p: Point): [number, number] => [p.x.value, p.z.value];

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

describe('Agent Headquarters on the ground floor', () => {
  it('is a digital apartment of seven rooms, every value designed', () => {
    expect(apartment?.kind).toBe('digital');
    expect(rooms.map((r) => r.name).sort()).toEqual([
      'HQ kitchen',
      'HQ library',
      'HQ lounge',
      'HQ meeting room',
      'HQ office',
      'HQ reception',
      'HQ workshop',
    ]);
    const designed = [
      ...rooms,
      ...walls.filter((w) => w.kind === 'interior' && w.apartmentId === apartment?.id),
      ...home.openings.filter(
        (o) =>
          o.id.startsWith('door-ground-floor-') &&
          walls.find((w) => w.id === o.wallId)?.apartmentId === apartment?.id,
      ),
    ];
    for (const item of designed) {
      const sources = new Set(values(item).map((v) => (v as { source: string }).source));
      expect([...sources], JSON.stringify(item).slice(0, 60)).toEqual(['designed']);
    }
  });

  it('reaches every room and the shared stairwell through doors from the reception', () => {
    const doors = modelUses(home).filter(
      (u) => u.levelId === LEVEL && u.typeId === 'door.interior',
    );
    const reached = new Set<string>([RECEPTION]);
    for (let grew = true; grew;) {
      grew = false;
      for (const { roomIds } of doors) {
        if (roomIds.length !== 2 || !roomIds.some((id) => reached.has(id))) continue;
        for (const id of roomIds) if (!reached.has(id)) grew = reached.add(id).size > 0;
      }
    }
    expect([...reached].sort()).toEqual(levelRooms.map((r) => r.id).sort());
    for (const door of doors) expect(door.hole?.width, door.id).toBeGreaterThanOrEqual(0.8);
    expect(apartment?.entrances?.map((e) => [e.roomId, e.viaId])).toEqual([
      [RECEPTION, 'door-ground-floor-reception-stairwell'],
    ]);
  });

  it('keeps every room at 6 m² or more, the office the largest', () => {
    const areas = new Map(rooms.map((r) => [r.id, area(r.outline)]));
    for (const [id, a] of areas) expect(a, id).toBeGreaterThanOrEqual(6);
    const largest = [...areas].sort((a, b) => b[1] - a[1])[0];
    expect(largest?.[0]).toBe('ground-floor-office');
  });

  it('meets the outer walls beside their windows and doors, never across one', () => {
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
    for (const inner of walls.filter((w) => w.kind === 'interior')) {
      for (const end of [inner.start, inner.end]) {
        for (const wall of outer) {
          const { t, near } = along(wall, xz(end));
          if (!near) continue;
          for (const o of home.openings.filter((o) => o.wallId === wall.id)) {
            const clear = inner.thickness.value / 2 + 0.05;
            const from = o.offset.value - clear;
            const to = o.offset.value + o.width.value + clear;
            expect(t <= from || t >= to, `${inner.id} meets ${o.id}`).toBe(true);
          }
        }
      }
    }
  });

  it('shares designed finishes only with the other digital apartment, without photos', () => {
    const digital = new Set(home.apartments.filter((a) => a.kind === 'digital').map((a) => a.id));
    for (const room of home.rooms) {
      const own = roomFinishUses(room);
      const designed = own.length > 0 && own.every((use) => use.source === 'designed');
      expect(designed, room.id).toBe(digital.has(room.apartmentId ?? ''));
      if (designed) for (const use of own) expect(use.photos, room.id).toBeUndefined();
    }
  });

  it('lets a room above the lowest level take finishes only in a digital apartment', () => {
    const json = raw();
    const attic = json.rooms.findIndex((r) => r.id === 'first-floor-landing');
    const room = json.rooms[attic];
    const owner = json.apartments.find((a) => a.id === room?.apartmentId);
    if (!room || !owner) throw new Error('the real home has no attic room in an apartment');
    expect(HomeModel.safeParse(json).success).toBe(true);
    delete owner.kind;
    const issues = HomeModel.safeParse(json).error?.issues ?? [];
    expect(issues.map((i) => [i.path.join('.'), i.message])).toContainEqual([
      `rooms.${attic}.finishes`,
      'Room "first-floor-landing" is on level "first-floor", which is not modelled inside: ' +
        'only rooms of the lowest level ("souterrain"), of a digital apartment and the house\'s shared rooms take finishes',
    ]);
  });
});
