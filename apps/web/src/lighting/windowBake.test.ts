import { describe, expect, it } from 'vitest';
import type { Vec3 } from '../geom/types';
import { aperturesOf, bakeOpening, sceneApertures, withApertures } from './bakeOpenings';
import {
  bakeBox,
  sampleSky,
  sampleTexel,
  sampleVolume,
  type BakeBox,
  type BakeLamp,
} from './lampBake';
import { addSkyNode, skyPatches } from './windowBake';

const A: BakeBox = { id: 'a', min: [0, 0, 0], max: [3.9, 2.5, 4] };
const B: BakeBox = { id: 'b', min: [4.1, 0, 0], max: [8, 2.5, 4] };
const bounds = ({ min, max }: BakeBox) => ({ low: min, high: max });

const opening = (
  id: string,
  type: string,
  wallId: string,
  center: Vec3,
  width: number,
  height: number,
) => ({
  id,
  type,
  wallId,
  center,
  size: [width, height, 0.3] as Vec3,
  rotationY: Math.PI / 2,
});

const WINDOW = opening('w', 'window', 'outer', [-0.15, 1.4, 2], 1.2, 1.2);
const DOOR = opening('d', 'door', 'inner', [4, 1, 2], 0.9, 2);
const EXTERIOR = new Set(['outer']);

const withOpenings = (box: BakeBox) =>
  aperturesOf(
    box,
    sceneApertures([WINDOW, DOOR, opening('e', 'door', 'outer', [8.15, 1, 1], 1, 2)], EXTERIOR),
  );

const lampInB: BakeLamp = {
  id: 'lamp',
  position: [6, 2.25, 2],
  color: [1, 1, 1],
  intensity: 65,
  range: 10,
  bounds: [bounds(B)],
};

const total = ([r, g, b]: Vec3) => r + g + b;

describe('the window layer', () => {
  it('lets the sky through windows and the french door, and spills lamps through interior doors', () => {
    const { windows, doors } = sceneApertures(
      [
        WINDOW,
        DOOR,
        opening('f', 'french-door', 'outer', [0, 1, 0], 2, 2.2),
        opening('e', 'door', 'outer', [0, 1, 3], 1, 2),
      ],
      EXTERIOR,
    );
    expect(windows.map(({ id }) => id)).toEqual(['w', 'f']);
    expect(doors.map(({ id }) => id)).toEqual(['d']);
  });

  it('gives each room box the openings in its walls, facing into it', () => {
    const a = withOpenings(A);
    const b = withOpenings(B);
    expect(a.windows.map(({ id }) => id)).toEqual(['w']);
    expect(a.doors.map(({ id }) => id)).toEqual(['d']);
    expect(b.windows).toEqual([]);
    expect(a.windows[0]?.normal[0]).toBeCloseTo(1);
    expect(a.doors[0]?.normal[0]).toBeCloseTo(-1);
    expect(b.doors[0]?.normal[0]).toBeCloseTo(1);
    expect(withApertures([A], undefined)).toEqual([A]);
  });

  it('integrates a unit sky over a half space to π for a surface facing it', () => {
    const wall = bakeOpening({
      ...opening('big', 'window', 'outer', [0, 0, 0], 60, 60),
      rotationY: 0,
    });
    const node = new Float32Array(4);
    addSkyNode(node, 0, skyPatches([wall]), [0, 0, 1], 0);
    const [a = 0, , , bz = 0] = node;
    expect(a - bz).toBeCloseTo(Math.PI, 1);
  });

  it('lights the room from its window, less with distance, and nothing behind the window', () => {
    const bake = bakeBox(withOpenings(A), []);
    const facing: Vec3 = [-1, 0, 0];
    const near = sampleSky(bake, A, [0.4, 1.4, 2], facing);
    const far = sampleSky(bake, A, [3.6, 1.4, 2], facing);
    expect(near).toBeGreaterThan(far);
    expect(far).toBeGreaterThan(0);
    expect(sampleSky(bake, A, [0.4, 1.4, 2], [1, 0, 0])).toBeLessThan(near);
    expect(total(sampleVolume(bake, A, [0.4, 1.4, 2], facing))).toBe(0);
    const [, , , floor = 0] = sampleTexel(bake, A, [0.6, 0, 2], false);
    const [, , , farFloor = 0] = sampleTexel(bake, A, [3.6, 0, 2], false);
    expect(floor).toBeGreaterThan(farFloor);
    expect(sampleSky(bakeBox(withOpenings(B), []), B, [4.5, 1.4, 2], facing)).toBe(0);
  });

  it('spills a lamp of the next room through the door, and only through it', () => {
    const bake = bakeBox(withOpenings(A), [lampInB]);
    expect(total(sampleVolume(bake, A, [3.5, 1.2, 2], [1, 0, 0]))).toBeGreaterThan(0);
    expect(total(sampleVolume(bake, A, [3.6, 1.2, 0.2], [1, 0, 0]))).toBe(0);
    const closed = bakeBox(A, [lampInB]);
    expect(total(sampleVolume(closed, A, [3.5, 1.2, 2], [1, 0, 0]))).toBe(0);
  });
});
