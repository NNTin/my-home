import { catalog, HomeModel, HomeSeed, LevelId, RoomId } from '@my-home/shared';
import { describe, expect, it } from 'vitest';
import homeJson from '../../../../data/homes/home.json';
import seedJson from '../../../../data/homes/home.seed.json';
import { buildHome } from '../builder/buildHome';
import type { Vec3 } from '../geom/types';
import { defaultVisibility } from '../builder/visibility';
import { furniture } from '../catalog/furniture';
import { createContext, defaultSettings } from '../editor/operations';
import { furnitureViews } from '../scene/furnitureViews';
import {
  assignPool,
  FADE,
  lampRooms,
  litEmitters,
  outsideBy,
  POOL_SIZE,
  priority,
  roomAt,
  roomRange,
  roomsSwitchedOn,
  sceneEmitters,
  SHADOW_LAMPS,
  STEEPEST,
  type Emitter,
  type LampRoom,
} from './lamps';

const room = (id: string, x0: number, x1: number): LampRoom => ({
  id,
  levelId: LevelId.parse('level'),
  outline: [
    [x0, 0],
    [x1, 0],
    [x1, 4],
    [x0, 4],
  ],
  floor: 0,
  ceiling: 2.5,
});
const rooms = [room('a', 0, 4), room('b', 4, 8)];

const emitter = (id: string, x: number, roomId = x < 4 ? 'a' : 'b'): Emitter => ({
  id,
  position: [x, 2.25, 2],
  color: '#ffffff',
  intensity: 65,
  range: 6,
  roomId,
  outline: rooms.find((r) => r.id === roomId)!.outline,
});
const empty = (n: number): undefined[] => Array.from({ length: n }, () => undefined);
const ids = (lit: readonly { emitter: Emitter }[]) => lit.map((l) => l.emitter.id);
const wanted = (emitters: readonly Emitter[], focus: Vec3, slots: number) =>
  litEmitters(emitters, focus, slots).map((l) => l.emitter);

function seeded(seed: number) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('the lamp pool', () => {
  it('has 6 lights on a phone and 12 on a desktop, of which 4 cast shadows there and none on a phone', () => {
    expect(POOL_SIZE).toEqual({ phone: 6, desktop: 12 });
    expect(SHADOW_LAMPS).toEqual({ phone: 0, desktop: 4 });
  });

  it('lights the emitters nearest the focus, the nearest on the first lights', () => {
    const emitters = [emitter('far', 7), emitter('near', 1), emitter('mid', 3)];
    expect(ids(litEmitters(emitters, [0, 0, 2], 3))).toEqual(['near', 'mid', 'far']);
    expect(assignPool(empty(2), wanted(emitters, [0, 0, 2], 2))).toEqual(['near', 'mid']);
  });

  it('never changes its size, and leaves lights without an emitter unassigned', () => {
    expect(assignPool(empty(6), wanted([emitter('one', 1)], [0, 0, 0], 6))).toEqual([
      'one',
      ...empty(5),
    ]);
    expect(assignPool(empty(6), wanted([], [0, 0, 0], 6))).toEqual(empty(6));
  });

  it('keeps a lamp on its light while it is lit, and frees the light of one that is not', () => {
    const emitters = [emitter('a1', 1), emitter('a2', 3), emitter('b1', 5), emitter('b2', 7)];
    const first = assignPool(empty(2), wanted(emitters, [0, 0, 2], 2));
    expect(first).toEqual(['a1', 'a2']);
    expect(assignPool(first, wanted(emitters, [2.5, 0, 2], 2))).toEqual(['a1', 'a2']);
    expect(assignPool(first, wanted(emitters, [3.9, 0, 2], 2))).toEqual(['b1', 'a2']);
    expect(assignPool(first, wanted(emitters, [8, 0, 2], 2))).toEqual(['b2', 'b1']);
    expect(assignPool(['gone', 'a1'], wanted(emitters.slice(0, 2), [0, 0, 2], 2))).toEqual([
      'a2',
      'a1',
    ]);
  });

  it('measures how far outside a room a point is, 0 inside it', () => {
    const outline = rooms[0]!.outline;
    expect(outsideBy(outline, 2, 2)).toBe(0);
    expect(outsideBy(outline, 5.5, 2)).toBeCloseTo(1.5, 9);
    expect(outsideBy(outline, 7, 8)).toBeCloseTo(5, 9);
  });

  it('puts the lamps of the room the focus is in before a nearer lamp of the next room', () => {
    const own = emitter('own', 0.5);
    const next = emitter('next', 4.5);
    const focus: Vec3 = [3, 2.25, 2];
    expect(Math.hypot(4.5 - 3)).toBeLessThan(Math.hypot(0.5 - 3));
    expect(priority(own, focus)).toBeLessThan(priority(next, focus));
    expect(ids(litEmitters([next, own], focus, 1))).toEqual(['own']);
  });

  it('lights every emitter fully while the pool has a light for each', () => {
    const emitters = [emitter('a1', 1), emitter('a2', 3), emitter('b1', 5)];
    expect(litEmitters(emitters, [0, 0, 2], 3).map((l) => l.share)).toEqual([1, 1, 1]);
    expect(litEmitters(emitters, [40, 0, 2], 6).map((l) => l.share)).toEqual([1, 1, 1]);
  });

  it('dims an emitter to nothing as it comes level with the first emitter left out', () => {
    const roomless = (id: string, x: number): Emitter => ({
      id,
      position: [x, 2.25, 2],
      color: '#ffffff',
      intensity: 65,
      range: 6,
    });
    const emitters = [roomless('a1', 1), roomless('a2', 3), roomless('b1', 5), roomless('b2', 7)];
    const at = (x: number) =>
      new Map(litEmitters(emitters, [x, 2.25, 2], 2).map((l) => [l.emitter.id, l.share]));
    const step = (lead: number) => {
      const t = Math.min(1, Math.max(0, lead / FADE));
      return t * t * (3 - 2 * t);
    };
    expect(at(1).get('a1')).toBe(1);
    expect(at(2).get('a1')).toBeCloseTo(step(2), 9);
    expect(at(2.5).get('a1')).toBeCloseTo(step(1), 9);
    expect(at(2.5).get('a1')).toBeLessThan(0.5);
    expect(at(2.999).get('a1')).toBeLessThan(0.001);
    expect([...at(3.001).keys()].sort()).toEqual(['a2', 'b1']);
    expect(at(3.001).get('b1')).toBeLessThan(0.001);
    expect(at(3.5).get('b1')).toBeCloseTo(step(1), 9);
  });

  it('changes no emitter by more than its steepest slope over a step, on either pool, with more emitters than lights', () => {
    const random = seeded(313);
    const emitters = Array.from({ length: 23 }, (_, i) =>
      emitter(`e${String(i).padStart(2, '0')}`, random() * 8),
    ).map((e) => ({ ...e, position: [e.position[0], 2.25, random() * 4] as Vec3 }));
    for (const slots of [POOL_SIZE.phone, POOL_SIZE.desktop]) {
      for (const step of [0.005, 0.025, 0.1]) {
        let at: Vec3 = [random() * 8, 1.6, random() * 4];
        let shares = new Map<string, number>();
        let worst = 0;
        for (let i = 0; i < 2000; i++) {
          const turn = random() * 2 * Math.PI;
          const next: Vec3 = [
            Math.min(11, Math.max(-3, at[0] + Math.cos(turn) * step)),
            1.6,
            Math.min(7, Math.max(-3, at[2] + Math.sin(turn) * step)),
          ];
          const moved = Math.hypot(next[0] - at[0], next[2] - at[2]);
          const now = new Map(
            litEmitters(emitters, next, slots).map((l) => [l.emitter.id, l.share]),
          );
          if (i > 0)
            for (const e of emitters)
              worst = Math.max(
                worst,
                Math.abs((now.get(e.id) ?? 0) - (shares.get(e.id) ?? 0)) - STEEPEST * moved,
              );
          [at, shares] = [next, now];
        }
        expect(worst).toBeLessThanOrEqual(1e-9);
      }
    }
    expect(STEEPEST).toBe(3);
  });

  it('ends a range at the bounds of the room: its farthest corner', () => {
    const at: Vec3 = [1, 2.25, 2];
    expect(roomRange(at, 6, rooms[0])).toBeCloseTo(Math.hypot(3, 2, 2.25), 6);
    expect(roomRange(at, 2, rooms[0])).toBe(2);
    expect(roomRange(at, 6, undefined)).toBe(6);
  });

  it('leaves out the lamps of a room switched off, keeps lamps without a room, and gives them back', () => {
    const porch: Emitter = {
      id: 'porch',
      position: [10, 2.25, 2],
      color: '#ffffff',
      intensity: 65,
      range: 6,
    };
    const all = [emitter('a1', 1), emitter('a2', 3), emitter('b1', 5), porch];
    const idsOf = (list: readonly Emitter[]) => list.map((e) => e.id);
    expect(idsOf(roomsSwitchedOn(all, new Set()))).toEqual(['a1', 'a2', 'b1', 'porch']);
    const aOff = roomsSwitchedOn(all, new Set(['a']));
    expect(idsOf(aOff)).toEqual(['b1', 'porch']);
    expect(idsOf(wanted(aOff, [1, 1.6, 2], 6)).sort()).toEqual(['b1', 'porch']);
    expect(idsOf(roomsSwitchedOn(all, new Set(['a', 'b'])))).toEqual(['porch']);
    expect(idsOf(roomsSwitchedOn(all, new Set(['elsewhere'])))).toEqual(idsOf(all));
    expect(idsOf(wanted(roomsSwitchedOn(all, new Set()), [1, 1.6, 2], 6))).toContain('a1');
  });

  it('finds the room a point is in', () => {
    expect(roomAt(rooms, [5, 1.6, 2])?.id).toBe('b');
    expect(roomAt(rooms, [5, 3, 2])).toBeUndefined();
    expect(roomAt(rooms, [9, 1.6, 2])).toBeUndefined();
  });

  it('puts emitters into the world, turned with their item', () => {
    const [e] = sceneEmitters(
      [
        {
          id: 'lamp',
          position: [2, 2.5, 2],
          rotationY: Math.PI / 2,
          roomId: RoomId.parse('a'),
          emitters: [{ position: [1, -0.25, 0], color: '#fff0dc', intensity: 65, range: 6 }],
        },
        { id: 'chair', position: [1, 0, 1], rotationY: 0 },
      ],
      rooms,
    );
    expect(e).toMatchObject({
      id: 'lamp',
      color: '#fff0dc',
      intensity: 65,
      roomId: RoomId.parse('a'),
    });
    expect(e!.position[0]).toBeCloseTo(2, 6);
    expect(e!.position[1]).toBeCloseTo(2.25, 6);
    expect(e!.position[2]).toBeCloseTo(1, 6);
    expect(e!.range).toBeLessThan(6);
    expect(e).not.toHaveProperty('beam');
  });

  it('keeps an emitter’s beam: a downward beam stays downward however its item is turned', () => {
    const beam = { inner: 0.5, outer: 1.2, residual: 0.05 };
    const [e] = sceneEmitters(
      [
        {
          id: 'lamp',
          position: [2, 2.5, 2],
          rotationY: 1,
          emitters: [{ position: [0, -0.25, 0], color: '#fff0dc', intensity: 65, range: 6, beam }],
        },
      ],
      rooms,
    );
    expect(e?.beam).toBe(beam);
  });
});

describe('the lamps of "Our home"', () => {
  const model = HomeModel.parse(structuredClone(homeJson));
  const seed = HomeSeed.parse(structuredClone(seedJson));
  const scene = buildHome(model);
  const ctx = createContext(model, furniture, defaultSettings);
  const items = seed.placements.map((p) => ({
    id: p.id,
    typeId: p.typeId,
    name: p.name,
    levelId: p.levelId,
    position: p.position,
    rotationY: p.rotationY,
    ...(p.mounting !== undefined && p.mounting !== 'floor' && { mounting: p.mounting }),
    ...(p.elevation !== undefined && p.elevation !== 0 && { elevation: p.elevation }),
    params: { ...p.params },
  }));
  const views = furnitureViews(ctx, items, scene, defaultVisibility(scene));
  const homeRooms = lampRooms(scene);
  const emitters = sceneEmitters(views, homeRooms);

  it('every light emits: a ceiling light below its ceiling, an RGB light above its floor, none past its room', () => {
    const emitting = new Set(views.filter((v) => (v.emitters ?? []).length > 0).map((v) => v.id));
    const ceiling = items.filter(
      (i) =>
        i.levelId === 'souterrain' &&
        (i.typeId === 'fixture.downlight' || i.typeId === 'fixture.ceiling-panel'),
    );
    const rgb = items.filter((i) => catalog.get(i.typeId)?.light);
    const displays = items.filter(
      (i) => i.typeId === 'furniture.display-cabinet' && i.params.light !== 'off',
    );
    const lights = [...ceiling, ...rgb, ...displays];
    expect(ceiling.length).toBeGreaterThan(0);
    expect(rgb.map((i) => i.typeId).sort()).toEqual([
      'furniture.hutch',
      'furniture.printer-cabinet',
    ]);
    expect([...emitting].sort()).toEqual(lights.map((l) => l.id).sort());
    expect(emitters.map((e) => e.id).sort()).toEqual(lights.map((l) => l.id).sort());
    for (const e of emitters) {
      const view = views.find((v) => v.id === e.id)!;
      if (ceiling.some((i) => i.id === e.id)) expect(e.position[1]).toBeLessThan(view.position[1]);
      else expect(e.position[1]).toBeGreaterThan(view.position[1]);
      expect(e.roomId).toMatch(/^souterrain-/);
      if (displays.some((i) => i.id === e.id)) {
        expect(e.roomId).toBe(
          {
            'souterrain-display-cabinet-4': 'souterrain-work-room',
            'souterrain-display-cabinet-5': 'souterrain-bed-room',
          }[e.id] ?? 'souterrain-living-room',
        );
        expect(e.range).toBeLessThanOrEqual(1.4);
      } else {
        expect(e.range).toBeGreaterThan(2);
      }
      expect(e.range).toBeLessThanOrEqual(6);
      if (e.roomId === 'souterrain-kitchen') expect(e.range).toBeLessThan(5);
      const own = homeRooms.find((r) => r.id === e.roomId)!;
      const farthest = Math.max(
        ...own.outline.flatMap(([x, z]) =>
          [own.floor, own.ceiling].map((y) =>
            Math.hypot(x - e.position[0], y - e.position[1], z - e.position[2]),
          ),
        ),
      );
      expect(e.range).toBeLessThanOrEqual(farthest + 1e-9);
    }
  });

  it('every room that is modelled inside has a placed fixture that lights it', () => {
    const lowest = [...model.levels].sort((a, b) => a.elevation.value - b.elevation.value)[0]!;
    const inside = model.rooms.filter((r) => r.levelId === lowest.id);
    expect(inside.length).toBeGreaterThan(0);
    const lit = new Set(emitters.map((e) => e.roomId));
    expect(inside.filter((r) => !lit.has(r.id)).map((r) => r.id)).toEqual([]);
    const upstairs = model.rooms.filter((r) => r.levelId !== lowest.id).map((r): string => r.id);
    expect(emitters.filter((e) => e.roomId !== undefined && upstairs.includes(e.roomId))).toEqual(
      [],
    );
  });

  it('a phone lights at most 6 of them', () => {
    const lit = litEmitters(emitters, [10, -2.6, -8], POOL_SIZE.phone);
    expect(lit.length).toBe(Math.min(POOL_SIZE.phone, emitters.length));
    expect(
      assignPool(
        empty(POOL_SIZE.phone),
        ids(lit).map((id) => emitters.find((e) => e.id === id)!),
      ).filter((id) => id !== undefined),
    ).toHaveLength(lit.length);
  });

  it('knows the room of every lamp, to rank it from outside', () => {
    for (const e of emitters) expect(e.outline?.length).toBeGreaterThanOrEqual(4);
  });
});
