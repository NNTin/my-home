import { describe, expect, it } from 'vitest';
import { Box3, Vector3, type Light } from 'three';
import { STEEPEST, type Emitter } from './lamps';
import type { Vec3 } from '../geom/types';
import { rigFor } from './rig';
import { graphicsDefaults, type Graphics } from '../graphics/settings';
import { deviceLights, lightOptions, SceneLights, shadowDrawn } from './sceneLights';

const OUTLINES: Record<string, [number, number][]> = {
  a: [
    [-1, 0],
    [5, 0],
    [5, 4],
    [-1, 4],
  ],
  b: [
    [9, 0],
    [14, 0],
    [14, 4],
    [9, 4],
  ],
};
const emitter = (id: string, x: number, roomId: string): Emitter => ({
  id,
  position: [x, 2.25, 2],
  color: '#fff0dc',
  intensity: 65,
  range: 4,
  roomId,
  outline: OUTLINES[roomId]!,
});
const emitters = [
  ...[0, 1, 2, 3, 4].map((i) => emitter(`a${i}`, i, 'a')),
  ...[0, 1, 2, 3].map((i) => emitter(`b${i}`, 10 + i, 'b')),
];

function lights(phone: boolean) {
  const made = new SceneLights(deviceLights(phone));
  made.setRig(rigFor({ kind: 'free' }));
  return made;
}
const all = (l: SceneLights) => l.group.children.filter((o) => (o as Light).isLight) as Light[];
const casting = (l: SceneLights) => all(l).filter((o) => o.castShadow);

describe('the scene lights', () => {
  it('a phone has 6 pool lights and one shadow, the sun: no lamp ever casts one', () => {
    const l = lights(true);
    expect(l.lamps).toHaveLength(6);
    expect(casting(l)).toEqual([l.sun]);
    expect(l.update({ emitters, focus: [0, 0, 2] })).toMatchObject({ lit: 6, reassigned: 6 });
    expect(l.update({ emitters, focus: [0, 0, 2] }).reassigned).toBe(0);
    expect(casting(l)).toEqual([l.sun]);
  });

  it('a desktop has 12 pool lights, of which 4 cast shadows, and the sun', () => {
    const l = lights(false);
    expect(l.lamps).toHaveLength(12);
    expect(l.shadowCasters).toHaveLength(4);
    expect(casting(l)).toHaveLength(5);
    expect(l.update({ emitters, focus: [0, 0, 2] }).lit).toBe(9);
    expect(l.assignment.slice(0, 4)).toEqual(['a0', 'a1', 'a2', 'a3']);
  });

  it('never adds or removes a light: unassigned ones stay, at intensity 0', () => {
    for (const phone of [true, false]) {
      const l = lights(phone);
      const count = all(l).length;
      expect(count).toBe(l.lamps.length + 1);
      l.update({ emitters: [], focus: [0, 0, 0] });
      expect(l.lamps.every((lamp) => lamp.intensity === 0)).toBe(true);
      l.update({ emitters: emitters.slice(0, 2), focus: [0, 0, 0] });
      expect(l.lamps.filter((lamp) => lamp.intensity > 0)).toHaveLength(2);
      expect(l.lamps.slice(2).every((lamp) => lamp.intensity === 0)).toBe(true);
      l.update({ emitters, focus: [0, 1.6, 2] });
      expect(all(l)).toHaveLength(count);
      expect(casting(l)).toHaveLength(phone ? 1 : 5);
    }
  });

  it('moves a light to its emitter with its colour, the intensity of the rig and its range', () => {
    const l = lights(true);
    l.update({ emitters: [emitters[0]!], focus: [0, 0, 0] });
    const lamp = l.lamps[0]!;
    expect(lamp.position.toArray()).toEqual([0, 2.25, 2]);
    expect(lamp.distance).toBe(4);
    expect(lamp.intensity).toBeCloseTo(65 * rigFor({ kind: 'free' }).lamps.intensity, 9);
    expect(`#${lamp.color.getHexString()}`).toBe('#fff0dc');
  });

  it('lights the same lamps the same way whatever tier is drawn: the pool knows no tier', () => {
    const fast = lights(true);
    const beautiful = lights(true);
    const frames = [
      { emitters, focus: [0, 0, 2] as [number, number, number] },
      { emitters, focus: [12, 1.6, 2] as [number, number, number] },
    ];
    for (const frame of frames) {
      fast.update(frame);
      beautiful.update(frame);
      expect(beautiful.assignment).toEqual(fast.assignment);
      expect(beautiful.lamps.map((x) => x.intensity)).toEqual(fast.lamps.map((x) => x.intensity));
    }
  });

  it('draws a lamp shadow again only when its lamp moved, or when asked to', () => {
    const l = lights(false);
    const settle = () => l.shadowCasters.forEach((lamp) => (lamp.shadow.needsUpdate = false));
    expect(l.update({ emitters, focus: [0, 0, 2] }).shadowsMoved).toBe(true);
    settle();
    expect(l.update({ emitters, focus: [0, 0, 2] }).shadowsMoved).toBe(false);
    expect(l.shadowCasters.some((lamp) => lamp.shadow.needsUpdate)).toBe(false);
    l.redrawLampShadows();
    expect(l.shadowCasters.every((lamp) => lamp.shadow.needsUpdate)).toBe(true);
  });

  it('draws the map again for a lamp that was unlit while the casters changed', () => {
    const l = lights(false);
    const settle = () => l.shadowCasters.forEach((lamp) => (lamp.shadow.needsUpdate = false));
    const one = [emitters[0]!];
    l.update({ emitters: one, focus: [0, 0, 2] });
    const lamp = l.shadowCasters[0]!;
    settle();
    l.update({ emitters: [], focus: [0, 0, 2] });
    expect(lamp.intensity).toBe(0);
    l.redrawLampShadows();
    expect(lamp.shadow.needsUpdate).toBe(false);
    expect(l.update({ emitters: one, focus: [0, 0, 2] }).shadowsMoved).toBe(true);
    expect(l.assignment[0]).toBe('a0');
    expect(lamp.shadow.needsUpdate).toBe(true);
  });

  it('gathers afresh on a change of view: the lamps nearest the eye cast the shadows, whatever was lit before', () => {
    const l = lights(false);
    const shadowed = () =>
      l.assignment
        .slice(0, 4)
        .filter((id) => id !== undefined)
        .sort();
    l.update({ emitters, focus: [13, 0, 2] });
    expect(shadowed()).toEqual(['b0', 'b1', 'b2', 'b3']);
    const inA = { emitters, focus: [0, 1.6, 2] as Vec3 };
    l.update(inA);
    expect(shadowed().some((id) => id.startsWith('a'))).toBe(false);
    l.regather();
    l.update(inA);
    expect(shadowed()).toEqual(['a0', 'a1', 'a2', 'a3']);
    const first = lights(false);
    first.update(inA);
    expect(first.assignment).toEqual(l.assignment);
  });

  const walk: Vec3[] = [
    [1, 1.6, 2],
    [4, 1.6, 2],
    [7, 1.6, 2],
    [7, 1.6, 9],
    [20, 1.6, 30],
    [11, 1.6, 2],
    [1, 1.6, 2],
  ];
  const lit = (l: SceneLights) => l.lamps.filter((lamp) => lamp.intensity > 0);

  it('holds the sun and the pool, and no other light', () => {
    for (const phone of [true, false]) {
      const l = lights(phone);
      expect(all(l)).toEqual([l.sun, ...l.lamps]);
      expect(Object.values(l).filter((value) => (value as Light | undefined)?.isLight)).toEqual([
        l.sun,
      ]);
    }
  });

  it('lights nothing at the eye: every lit lamp is at an emitter, in a lit room, a room without a lamp and outdoors', () => {
    const places = new Set(emitters.map((e) => e.position.join(',')));
    for (const phone of [true, false]) {
      const l = lights(phone);
      for (const focus of walk) {
        l.update({ emitters, focus });
        expect(lit(l).length).toBeGreaterThan(0);
        for (const light of all(l)) {
          expect(light.position.toArray()).not.toEqual(focus);
          if (light !== l.sun && light.intensity > 0)
            expect(places.has(light.position.toArray().join(','))).toBe(true);
        }
      }
    }
  });

  it('lights nothing at all where no fixture emits: no fill takes the place of a lamp', () => {
    for (const phone of [true, false]) {
      const l = lights(phone);
      for (const focus of walk) {
        const state = l.update({ emitters: [], focus });
        expect(state).toMatchObject({ lit: 0, output: 0 });
        expect(all(l).filter((light) => light.intensity > 0)).toEqual([l.sun]);
      }
    }
  });

  it('keeps the sun as it is wherever the eye goes', () => {
    const l = lights(true);
    l.update({ emitters, focus: walk[0]! });
    const [intensity, position] = [l.sun.intensity, l.sun.position.toArray()];
    for (const focus of walk) {
      l.update({ emitters, focus });
      expect(l.sun.intensity).toBe(intensity);
      expect(l.sun.position.toArray()).toEqual(position);
    }
  });

  const brightness = (l: SceneLights) =>
    new Map(
      l.assignment.flatMap((id, index) =>
        id === undefined ? [] : [[id, l.lamps[index]!.intensity] as const],
      ),
    );
  const full = 65 * rigFor({ kind: 'eye' }).lamps.intensity;

  it('walks from room to room and outdoors without a jump: a step changes a lamp by its slope at most, and a light changes hands only while dark', () => {
    for (const phone of [true, false]) {
      const many = [
        ...emitters,
        ...[0, 1, 2, 3, 4, 5, 6, 7].map((i) => emitter(`c${i}`, 5.5 + i * 0.4, i % 2 ? 'a' : 'b')),
      ];
      const l = lights(phone);
      const step = 0.02;
      const allowed = STEEPEST * step * full + 1e-9;
      let before: Map<string, number> | undefined;
      let slots = [...l.assignment];
      for (let x = -2; x <= 16; x += step) {
        l.update({ emitters: many, focus: [x, 1.6, 2] });
        const now = brightness(l);
        if (before)
          for (const e of many)
            expect(Math.abs((now.get(e.id) ?? 0) - (before.get(e.id) ?? 0))).toBeLessThanOrEqual(
              allowed,
            );
        const earlier = before;
        if (earlier)
          l.assignment.forEach((id, index) => {
            const left = slots[index];
            if (id === left) return;
            if (id !== undefined) expect(now.get(id)).toBeLessThanOrEqual(allowed);
            if (left !== undefined) expect(earlier.get(left)).toBeLessThanOrEqual(allowed);
          });
        [before, slots] = [now, [...l.assignment]];
      }
      expect(many.length).toBeGreaterThan(l.lamps.length);
    }
  });

  it('gives the same lamps the same light after a step over a room boundary and back', () => {
    for (const phone of [true, false]) {
      const l = lights(phone);
      const sides: Vec3[] = [
        [4.99, 1.6, 2],
        [5.01, 1.6, 2],
      ];
      l.update({ emitters, focus: sides[0]! });
      const first = brightness(l);
      for (let i = 0; i < 6; i++) {
        l.update({ emitters, focus: sides[1]! });
        expect(l.update({ emitters, focus: sides[0]! }).reassigned).toBe(0);
        expect(brightness(l)).toEqual(first);
      }
    }
  });

  it('keeps the lamp of the next room by the opening lit across it', () => {
    const l = lights(true);
    for (const x of [8.5, 8.9, 9.1, 9.5]) {
      l.update({ emitters, focus: [x, 1.6, 2] });
      const now = brightness(l);
      expect(now.get('a4')).toBeGreaterThan(0);
      expect(now.get('b0')).toBeGreaterThan(0);
    }
  });

  it('lights no lamp when the rig turns them off', () => {
    const l = new SceneLights(deviceLights(true));
    l.setRig({ ...rigFor({ kind: 'free' }), lamps: { on: false, intensity: 1 } });
    expect(l.update({ emitters, focus: [0, 0, 2] }).lit).toBe(0);
  });

  it('are made for the graphics settings at hand: no shadows, fewer lamps, a larger sun map', () => {
    const desktop = graphicsDefaults(false);
    const off = new SceneLights(lightOptions({ ...desktop, shadows: false }));
    expect(casting(off)).toHaveLength(0);
    const two = new SceneLights(lightOptions({ ...desktop, lamps: 2, shadowLamps: 4 }));
    expect(two.lamps).toHaveLength(2);
    expect(two.shadowCasters).toHaveLength(2);
    const none = new SceneLights(lightOptions({ ...desktop, lamps: 0 }));
    expect(none.lamps).toHaveLength(0);
    expect(casting(none)).toEqual([none.sun]);
    const sharp = new SceneLights(lightOptions({ ...desktop, sunShadowMap: 4096 }));
    expect(sharp.sun.shadow.mapSize.x).toBe(4096);
  });

  it('keep the lamps chosen for the view when dynamic lighting is off', () => {
    const l = lights(true);
    l.setOptions({ ...deviceLights(true), dynamic: false });
    l.update({ emitters, focus: [0, 0, 2] });
    const held = [...l.assignment];
    l.update({ emitters, focus: [12, 0, 2] });
    expect(l.assignment).toEqual(held);
    l.regather();
    l.update({ emitters, focus: [12, 0, 2] });
    expect(l.assignment).not.toEqual(held);
  });

  it('draw the sun shadow sharp in a beautiful frame when soft shadows are off', () => {
    const l = lights(false);
    l.setShadowFilter(true);
    const soft = l.sun.shadow.radius;
    l.setOptions({ ...deviceLights(false), softShadows: false });
    l.setShadowFilter(true);
    expect(l.sun.shadow.radius).toBeLessThan(soft);
  });
});

describe('the scene lights after a light setting changes', () => {
  const desktop = graphicsDefaults(false);
  const asked = (change: Partial<Graphics>) => lightOptions({ ...desktop, ...change });
  const inA = { emitters, focus: [0, 1.6, 2] as Vec3 };
  const made = (change: Partial<Graphics> = {}) => {
    const l = new SceneLights(asked(change));
    l.setRig(rigFor({ kind: 'free' }));
    return l;
  };
  const drawn = (l: SceneLights) => [l.sun, ...l.shadowCasters];
  const settle = (l: SceneLights) => drawn(l).forEach((x) => (x.shadow.needsUpdate = false));
  const bounds = new Box3(new Vector3(-1, 0, 0), new Vector3(14, 3, 4));

  it('lights at most the lamps asked for, from the first slots, as lights made for them would', () => {
    const l = made();
    l.update(inA);
    expect(l.setOptions(asked({ lamps: 2 }))).toBe(false);
    expect(l.update(inA).lit).toBe(2);
    const two = made({ lamps: 2 });
    two.update(inA);
    expect(l.lamps).toHaveLength(12);
    expect(l.assignment.slice(0, 2)).toEqual(two.assignment);
    expect(l.lamps.slice(0, 2).map((lamp) => lamp.intensity)).toEqual(
      two.lamps.map((lamp) => lamp.intensity),
    );
    expect(l.lamps.slice(2).every((lamp) => lamp.intensity === 0)).toBe(true);
    expect(l.lamps.map(shadowDrawn)).toEqual(l.lamps.map((_, i) => i < 2));
    expect(l.setOptions(asked({ lamps: 0 }))).toBe(false);
    expect(l.update(inA)).toMatchObject({ lit: 0, output: 0 });
    expect(l.lamps.filter(shadowDrawn)).toEqual([]);
  });

  it('fades the shadows out, draws no map while they are out, and draws each again when they are back', () => {
    const l = made();
    l.update(inA);
    settle(l);
    expect(l.setOptions(asked({ shadows: false }))).toBe(false);
    expect(casting(l)).toEqual(drawn(l));
    expect(casting(l).filter(shadowDrawn)).toEqual([]);
    l.fitSunShadow(bounds);
    l.redrawLampShadows();
    expect(l.update(inA).shadowsMoved).toBe(false);
    expect(drawn(l).some((x) => x.shadow.needsUpdate)).toBe(false);
    expect(l.setOptions(asked({}))).toBe(false);
    expect(l.sun.shadow.needsUpdate).toBe(true);
    expect(l.update(inA).shadowsMoved).toBe(true);
    expect(l.shadowCasters.every((lamp) => lamp.shadow.needsUpdate)).toBe(true);
    expect(casting(l).filter(shadowDrawn)).toEqual(casting(l));
  });

  it('shows fewer lamp shadows than it has from the first slots, and fits the sun shadow without drawing it while out', () => {
    const l = made();
    expect(l.setOptions(asked({ shadowLamps: 1 }))).toBe(false);
    l.update(inA);
    expect(l.lamps.map(shadowDrawn)).toEqual(l.lamps.map((_, i) => i < 1));
    l.setOptions(asked({ shadows: false }));
    settle(l);
    const far = l.sun.shadow.camera.far;
    l.fitSunShadow(new Box3(new Vector3(-30, 0, -30), new Vector3(30, 9, 30)));
    expect(l.sun.shadow.camera.far).not.toBe(far);
    expect(l.sun.shadow.needsUpdate).toBe(false);
  });

  it('draws the sun map at its new size once, and only while its shadow shows', () => {
    const l = made();
    settle(l);
    expect(l.setOptions(asked({ sunShadowMap: 4096 }))).toBe(false);
    expect(l.sun.shadow.mapSize.toArray()).toEqual([4096, 4096]);
    expect(l.sun.shadow.needsUpdate).toBe(true);
    settle(l);
    l.sun.shadow.mapSize.set(2048, 2048);
    l.setOptions(asked({ sunShadowMap: 4096 }));
    expect(l.sun.shadow.needsUpdate).toBe(false);
    l.setOptions(asked({ shadows: false, sunShadowMap: 1024 }));
    expect(l.sun.shadow.mapSize.x).toBe(1024);
    expect(l.sun.shadow.needsUpdate).toBe(false);
  });

  it('makes the lights a setting needs beyond its set, once, after the ones it has', () => {
    const l = made({ lamps: 2, shadows: false });
    const first = [...l.lamps];
    expect(casting(l)).toEqual([]);
    expect(l.setOptions(asked({}))).toBe(true);
    expect(l.lamps).toHaveLength(12);
    expect(l.lamps.slice(0, 2).every((lamp, i) => lamp === first[i])).toBe(true);
    expect(all(l)).toEqual([l.sun, ...l.lamps]);
    expect(casting(l)).toEqual([l.sun, ...l.lamps.slice(0, 4)]);
    expect(l.lightSet).toEqual({ lamps: 12, shadowLamps: 4, sunShadow: true });
    expect(l.setOptions(asked({ lamps: 2, shadows: false }))).toBe(false);
    expect(l.setOptions(asked({}))).toBe(false);
    expect(all(l)).toHaveLength(13);
  });
});
