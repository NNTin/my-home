import { describe, expect, it } from 'vitest';
import type { Vec3 } from '../geom/types';
import {
  bakeBox,
  boxKey,
  falloff,
  NODE_FLOATS,
  sampleMap,
  sampleVolume,
  type BakeBox,
  type BakeLamp,
} from './lampBake';

const A: BakeBox = { id: 'a', min: [0, 0, 0], max: [3.9, 2.5, 4] };
const B: BakeBox = { id: 'b', min: [4.1, 0, 0], max: [8, 2.5, 4] };
const bounds = ({ min, max }: BakeBox) => ({ low: min, high: max });
const DOWN = { inner: Math.PI / 6, outer: (Math.PI * 7) / 18, residual: 0.05 };

const lamp = (over: Partial<BakeLamp> = {}): BakeLamp => ({
  id: 'lamp',
  position: [6, 2.25, 2],
  color: [1, 0.8, 0.6],
  intensity: 65,
  range: 10,
  bounds: [bounds(B)],
  ...over,
});

const total = ([r, g, b]: Vec3) => r + g + b;

describe('the lamp bake', () => {
  it('lights no point of a room from a lamp behind a wall without a door', () => {
    const bake = bakeBox(A, [lamp()]);
    expect(bake.volume.every((v) => v === 0)).toBe(true);
    expect(total(sampleVolume(bake, A, [3.8, 1.2, 2], [1, 0, 0]))).toBe(0);
    expect(total(sampleMap(bake, A, [3.8, 0, 2], false))).toBe(0);
  });

  it('spills a lamp into the room it opens to', () => {
    const open = lamp({ bounds: [bounds(B), bounds(A)] });
    const bake = bakeBox(A, [open]);
    expect(total(sampleVolume(bake, A, [3.5, 1.2, 2], [1, 0, 0]))).toBeGreaterThan(0);
    expect(total(sampleMap(bake, A, [3.5, 0, 2], false))).toBeGreaterThan(0);
  });

  it('keeps the ceiling above a downlight under a tenth of the floor below it', () => {
    const down = lamp({ position: [2, 2.25, 2], bounds: [bounds(A)], beam: DOWN });
    const bake = bakeBox(A, [down]);
    const ceiling = total(sampleMap(bake, A, [2, 2.5, 2], true));
    const floor = total(sampleMap(bake, A, [2, 0, 2], false));
    expect(floor).toBeGreaterThan(0);
    expect(ceiling).toBeLessThan(floor * 0.1);
    expect(total(sampleMap(bake, A, [2.4, 2.5, 2], true))).toBeGreaterThan(ceiling);
  });

  it('gives the floor under a lamp the light of the pool lamp it replaces', () => {
    const bare = lamp({ position: [2, 2.25, 2], bounds: [bounds(A)], color: [1, 1, 1] });
    const [x, , z] = [2.025, 0, 2.025];
    const distance = Math.hypot(x - 2, 2.25, z - 2);
    const cos = 2.25 / distance;
    const [r] = sampleMap(bakeBox(A, [bare]), A, [x, 0, z], false);
    expect(r).toBeCloseTo(65 * falloff(distance, 10, 0.1) * cos, 4);
  });

  it('is a pure function of the data: the same bake every time, in any lamp order', () => {
    const lamps = [
      lamp({ bounds: [bounds(B), bounds(A)] }),
      lamp({ id: 'other', position: [1, 2.25, 1], bounds: [bounds(A)] }),
    ];
    expect(bakeBox(A, lamps)).toEqual(bakeBox(A, lamps));
    expect(boxKey(A, lamps)).toBe(boxKey(A, [...lamps].reverse()));
  });

  it('keys a room only by the lamps that reach it, so a lamp elsewhere bakes no other room', () => {
    expect(boxKey(A, [lamp()])).toBe(boxKey(A, []));
    expect(boxKey(A, [lamp({ bounds: [bounds(B), bounds(A)] })])).not.toBe(boxKey(A, []));
    expect(boxKey(B, [lamp()])).not.toBe(boxKey(B, []));
  });

  it('spans each room box with its nodes, the outer ones on its faces', () => {
    const bake = bakeBox(A, [lamp({ position: [2, 2.25, 2], bounds: [bounds(A)] })]);
    expect(bake.nodes).toEqual([11, 8, 11]);
    expect(bake.tile).toEqual([78, 80]);
    expect(bake.volume).toHaveLength(11 * 8 * 11 * NODE_FLOATS);
  });
});
