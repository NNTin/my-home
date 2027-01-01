import { describe, expect, it } from 'vitest';
import type { Vec3 } from '../geom/types';
import { rigFor } from './rig';
import { assignPool, lampSeen, litEmitters, priority, type Emitter } from './lamps';
import { deviceLights, SceneLights, shadowDrawn } from './sceneLights';

const ROOMS = ['a', 'b', 'c', 'd'] as const;
const OPEN: Record<string, readonly string[]> = { a: [], b: ['c'], c: ['b'], d: [] };

const emitter = (id: string, x: number, roomId: string | undefined): Emitter => ({
  id,
  position: [x, 2.25, 2],
  color: '#ffffff',
  intensity: 65,
  range: 6,
  ...(roomId && {
    roomId,
    reaches: [roomId, ...(OPEN[roomId] ?? [])],
    outline: [
      [x - 2, 0],
      [x + 2, 0],
      [x + 2, 4],
      [x - 2, 4],
    ],
  }),
});

function seeded(seed: number) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function scenario(seed: number) {
  const random = seeded(seed);
  const count = 1 + Math.floor(random() * 16);
  const emitters = Array.from({ length: count }, (_, i) => {
    const pick = Math.floor(random() * (ROOMS.length + 1));
    return emitter(`e${i}`, random() * 30, ROOMS[pick]);
  });
  const seen = new Set(ROOMS.filter(() => random() < 0.4));
  const focus: Vec3 = [random() * 30, 1.6, random() * 4];
  const slots = Math.floor(random() * 13);
  return { emitters, seen, focus, slots, random };
}

describe('the lamps of the rooms the view sees', () => {
  it('never lights a lamp of an unseen room while a lamp of a seen room is left out', () => {
    for (let seed = 1; seed <= 400; seed += 1) {
      const { emitters, seen, focus, slots } = scenario(seed);
      const lit = litEmitters(emitters, focus, slots, seen);
      const litIds = new Set(lit.map((l) => l.emitter.id));
      const seenLeftOut = emitters.some((e) => lampSeen(e, seen) && !litIds.has(e.id));
      if (seenLeftOut)
        expect(
          lit.every((l) => l.seen),
          `seed ${seed}`,
        ).toBe(true);
      for (const l of lit) expect(l.seen).toBe(lampSeen(l.emitter, seen));
      expect(lit.length).toBe(Math.min(slots, emitters.length));
    }
  });

  it('still lights a lamp of an unseen room, fully, while the pool has a light for each', () => {
    const emitters = [emitter('near', 1, 'a'), emitter('far', 20, 'd')];
    const lit = litEmitters(emitters, [20, 1.6, 2], 6, new Set(['a']));
    expect(lit.map((l) => [l.emitter.id, l.share, l.seen])).toEqual([
      ['near', 1, true],
      ['far', 1, false],
    ]);
  });

  it('counts a lamp as seen when its light reaches a seen room through an opening, and a lamp without a room always', () => {
    expect(lampSeen(emitter('c', 10, 'c'), new Set(['b']))).toBe(true);
    expect(lampSeen(emitter('d', 10, 'd'), new Set(['b']))).toBe(false);
    expect(lampSeen(emitter('out', 10, undefined), new Set())).toBe(true);
    expect(lampSeen(emitter('d', 10, 'd'), undefined)).toBe(true);
  });

  it('ranks as before without a set of seen rooms: the nearest lamps first', () => {
    for (let seed = 1; seed <= 100; seed += 1) {
      const { emitters, focus, slots } = scenario(seed);
      const nearest = [...emitters]
        .sort((a, b) => priority(a, focus) - priority(b, focus) || (a.id < b.id ? -1 : 1))
        .slice(0, slots)
        .map((e) => e.id);
      expect(litEmitters(emitters, focus, slots).map((l) => l.emitter.id)).toEqual(nearest);
    }
  });

  it('never gives a lamp of an unseen room a shadow slot, over any sequence of views', () => {
    const POOL = 12;
    const SHADOWS = 4;
    for (let seed = 1; seed <= 100; seed += 1) {
      const random = seeded(seed);
      let slots: (string | undefined)[] = Array.from({ length: POOL }, () => undefined);
      for (let step = 0; step < 20; step += 1) {
        const { emitters, seen, focus } = scenario(seed * 100 + step);
        const lit = litEmitters(emitters, focus, POOL, seen);
        const unseen = new Set(lit.filter((l) => !l.seen).map((l) => l.emitter.id));
        slots = assignPool(
          slots,
          lit.map((l) => l.emitter),
          SHADOWS,
          unseen,
        );
        slots.slice(0, SHADOWS).forEach((id) => expect(id && unseen.has(id)).toBeFalsy());
        for (const l of lit.filter((w) => w.seen)) expect(slots).toContain(l.emitter.id);
        expect(new Set(slots.filter(Boolean)).size).toBe(slots.filter(Boolean).length);
        if (random() < 0.2) slots = slots.map(() => undefined);
      }
    }
  });

  it('draws shadow maps only for lamps of seen rooms, and lights the others without one', () => {
    const l = new SceneLights(deviceLights(false));
    l.setRig(rigFor({ kind: 'free' }));
    const emitters = [
      emitter('a0', 0, 'a'),
      emitter('a1', 1, 'a'),
      emitter('d0', 2, 'd'),
      emitter('d1', 3, 'd'),
      emitter('d2', 4, 'd'),
    ];
    const state = l.update({ emitters, focus: [2, 1.6, 2], seen: new Set(['a']) });
    expect(state.lit).toBe(5);
    const shadowed = l.lamps
      .map((lamp, i) => [lamp, l.assignment[i]] as const)
      .filter(([lamp, id]) => id !== undefined && shadowDrawn(lamp) && lamp.intensity > 0)
      .map(([, id]) => id);
    expect(shadowed.sort()).toEqual(['a0', 'a1']);
    expect(l.assignment.slice(4).filter(Boolean).sort()).toEqual(['d0', 'd1', 'd2']);
  });
});
