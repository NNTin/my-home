import { describe, expect, it } from 'vitest';
import { STRIDE, roomMesh, rayLines } from './mesh';
import { flipRows, readbackSize } from './readback';
import {
  CUBE_AHEAD,
  MARK_AHEAD,
  destination,
  distanceTo,
  grabbables,
  resetCubes,
  roomAt,
  targetOf,
} from './room';
import { PINCHES_ASKED, STILL_MS, TRIES_ASKED, scriptedRun } from './script';

describe('the test room', () => {
  const room = roomAt(-0.02, { x: 1, z: 2 }, { x: 0, z: -3 });

  it('puts three cubes ahead of the user, each with a mark further on', () => {
    const expected = [0.3, 1, 1.7];
    room.cubes.forEach((cube, index) => {
      expect(cube.x).toBeCloseTo(expected[index]!);
      expect(cube.z).toBeCloseTo(2 - CUBE_AHEAD);
    });
    for (const cube of room.cubes) {
      expect(distanceTo(cube, cube.mark)).toBeCloseTo(MARK_AHEAD);
      expect(destination(cube)).toBe(cube.mark);
    }
    expect(grabbables(room)[1]).toMatchObject({ id: 1, x: 1, y: -0.02 + 0.15, half: 0.15 });
  });

  it('sends a cube home again once it stands on its mark', () => {
    const cube = room.cubes[0]!;
    cube.at = 'mark';
    expect(destination(cube)).toBe(cube.home);
    cube.at = 'home';
  });

  it('puts every cube back on its home for a new run', () => {
    const moved = roomAt(0, { x: 0, z: 0 }, { x: 0, z: -1 });
    const cube = moved.cubes[2]!;
    cube.x = 5;
    cube.z = 5;
    cube.at = 'mark';
    resetCubes(moved);
    expect([cube.x, cube.z, cube.at]).toEqual([cube.home.x, cube.home.z, 'home']);
  });

  it('cycles the target through the cubes', () => {
    expect([0, 1, 2, 3, 4].map(targetOf)).toEqual([0, 1, 2, 0, 1]);
  });

  it('draws the floor, four walls, the cubes and a ring per cube', () => {
    const drawn = roomMesh(room, 1, null);
    expect(drawn.triangles.length / STRIDE).toBe(6 + 4 * 6 + 3 * 5 * 6);
    expect(drawn.lines.length % STRIDE).toBe(0);
    expect(rayLines({ x: 0, y: 0, z: 0 }, { x: 1, y: 1, z: 1 })).toHaveLength(2 * STRIDE);
  });

  it('looks along -z when the view has no horizontal direction', () => {
    const level = roomAt(0, { x: 0, z: 0 }, { x: 0, z: 0 });
    expect(level.forward).toEqual({ x: 0, z: -1 });
  });
});

describe('the readback', () => {
  it('scales the short side to 240 px and never up', () => {
    expect(readbackSize(886, 1920)).toEqual({ width: 240, height: 520 });
    expect(readbackSize(1920, 886)).toEqual({ width: 520, height: 240 });
    expect(readbackSize(100, 200)).toEqual({ width: 100, height: 200 });
  });

  it('turns the bottom-up rows of readPixels top-down', () => {
    const pixels = new Uint8Array([1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3]);
    expect([...flipRows(pixels, 1, 3)]).toEqual([3, 3, 3, 3, 2, 2, 2, 2, 1, 1, 1, 1]);
  });
});

describe('the scripted run', () => {
  const open = Array.from({ length: 21 }, (_, i) => ({ x: i, y: i }));

  it('holds still, then counts pinches, then moves', () => {
    const run = scriptedRun('GPU', 'every', 0);
    expect(run.prompt(0)).toMatch(/still: 5 s/);
    run.frame(100, open);
    run.frame(200, null);
    run.pinch('closed');
    run.frame(STILL_MS, open);
    expect(run.phase).toBe('pinch');
    expect(run.measure).toMatchObject({ stillFrames: 2, stillHandFrames: 1, falsePinches: 1 });
    for (let i = 0; i < PINCHES_ASKED; i++) {
      run.pinch('closed');
      run.pinch('opened');
    }
    run.drop(true, true);
    expect(run.measure.tries).toBe(0);
    run.donePinching();
    expect(run.phase).toBe('move');
    expect(run.measure.pinchesDetected).toBe(PINCHES_ASKED);
    run.drop(true, true);
    run.drop(true, false);
    run.drop(false, false);
    for (let i = 3; i < TRIES_ASKED; i++) run.drop(true, true);
    expect(run.phase).toBe('done');
    expect(run.measure).toMatchObject({ tries: 10, intendedPicked: 9, dropsWithin: 8 });
    run.drop(true, true);
    expect(run.measure.tries).toBe(10);
  });

  it('measures the jitter of the still hand', () => {
    const run = scriptedRun('CPU', 'second', 0);
    run.frame(10, open);
    run.frame(20, open);
    run.frame(STILL_MS + 1, null);
    expect(run.measure.jitterPx).toBe(0);
  });
});
