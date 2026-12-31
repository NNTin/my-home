import { Scene, Texture, WebGLRenderTarget } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { roomCubeUniforms } from '../finishes/bakedSurface';
import { reflectionUniforms } from '../finishes/surface';
import type { SceneEnvironment } from './environment';
import { insideLampOutline, type LampRoom } from './lamps';
import { RoomReflections, type ReflectionView } from './reflections';
import { capturePoint, RoomCubes, ROOM_CUBES_KEPT, slotRooms, type Capture } from './roomCubes';
import type { SunInterior } from './sunShadow';

const rect = (id: string, x: number, z: number, size = 4): LampRoom => ({
  id,
  levelId: 'eg',
  outline: [
    [x, z],
    [x + size, z],
    [x + size, z + size],
    [x, z + size],
  ],
  floor: 0,
  ceiling: 2.5,
});

const ell: LampRoom = {
  id: 'ell',
  levelId: 'eg',
  outline: [
    [0, 0],
    [6, 0],
    [6, 1],
    [1, 1],
    [1, 6],
    [0, 6],
  ],
  floor: 0,
  ceiling: 2.5,
};

const ROOMS = [rect('a', 0, 0), rect('b', 4, 0), rect('c', 8, 0), rect('d', 12, 0)];

function capturing() {
  const at: [number, number, number][] = [];
  const targets: WebGLRenderTarget[] = [];
  const capture: Capture = (_scene, point) => {
    at.push(point);
    const target = new WebGLRenderTarget(1, 1);
    target.texture.mipmaps = Array.from({ length: 3 }, () => ({
      data: new Uint8Array(),
      width: 1,
      height: 1,
    }));
    vi.spyOn(target, 'dispose');
    targets.push(target);
    return target;
  };
  return { at, targets, capture };
}

const view = (over: Partial<Parameters<RoomCubes['update']>[1]> = {}) => ({
  rooms: ROOMS,
  at: [1, 1.6, 1] as [number, number, number],
  moving: false,
  version: 0,
  ...over,
});

describe('the reflections of every room', () => {
  it('captures a room from a point inside it that never follows the eye', () => {
    expect(capturePoint(rect('a', 0, 0))).toEqual([2, 1.25, 2]);
    const [x, , z] = capturePoint(ell);
    expect(insideLampOutline(ell.outline, x, z)).toBe(true);
    expect(capturePoint(ell)).toEqual(capturePoint({ ...ell }));
  });

  it("gives the slots to the eye's room and the rooms nearest to it", () => {
    expect(slotRooms(ROOMS, [5, 1.6, 1]).map(({ id }) => id)).toEqual(['b', 'a', 'c']);
    expect(slotRooms(ROOMS, [13, 1.6, 1]).map(({ id }) => id)).toEqual(['d', 'c', 'b']);
  });

  it('captures one room a frame, never while moving, and asks for frames until each slot is shown', () => {
    const { at, capture } = capturing();
    const cubes = new RoomCubes(capture, roomCubeUniforms);
    const scene = new Scene();
    expect(cubes.update(scene, view({ moving: true }))).toBe(true);
    expect(at).toHaveLength(0);
    expect(cubes.update(scene, view())).toBe(true);
    expect(cubes.update(scene, view())).toBe(true);
    expect(cubes.update(scene, view())).toBe(false);
    expect(at).toEqual([
      [2, 1.25, 2],
      [6, 1.25, 2],
      [10, 1.25, 2],
    ]);
    expect(cubes.update(scene, view())).toBe(false);
    expect(at).toHaveLength(3);
    expect(roomCubeUniforms.roomReflections.value).toBe(3);
    expect(roomCubeUniforms.roomReflectionMin.value[1]?.toArray()).toEqual([4, 0, 0]);
    expect(roomCubeUniforms.roomReflectionAt.value[2]?.toArray()).toEqual([10, 1.25, 2]);
    expect(roomCubeUniforms.roomReflectionLod.value[0]).toBe(2);
    cubes.dispose();
    expect(roomCubeUniforms.roomReflections.value).toBe(0);
  });

  it('keeps a stale cube until its room is captured again, and no more cubes than it keeps', () => {
    const { targets, capture } = capturing();
    const cubes = new RoomCubes(capture, roomCubeUniforms);
    const scene = new Scene();
    for (let k = 0; k < 3; k++) cubes.update(scene, view());
    const first = targets[0];
    expect(cubes.update(scene, view({ version: 1, moving: true }))).toBe(true);
    expect(roomCubeUniforms.roomReflection0.value).toBe(first?.texture);
    cubes.update(scene, view({ version: 1 }));
    expect(first?.dispose).toHaveBeenCalled();
    expect(roomCubeUniforms.roomReflection0.value).toBe(targets[3]?.texture);
    const many = Array.from({ length: 10 }, (_, k) => rect(`r${k}`, k * 4, 10));
    for (let k = 0; k < 10; k++)
      for (let f = 0; f < 3; f++)
        cubes.update(scene, view({ rooms: many, at: [k * 4 + 1, 1.6, 11] }));
    const live = targets.filter((t) => vi.mocked(t.dispose).mock.calls.length === 0);
    expect(live.length).toBeLessThanOrEqual(ROOM_CUBES_KEPT);
    cubes.dispose();
  });

  it('takes the room cubes with the baked lamps, and the eye room’s cube without', () => {
    const { capture, at } = capturing();
    const environment: SceneEnvironment = {
      studio: new Texture(),
      room: (scene, point) => capture(scene, point),
      irradiance: () => undefined,
      compilables: () => [],
      dispose: vi.fn(),
    };
    const reflections = new RoomReflections(environment, reflectionUniforms, roomCubeUniforms);
    const interior: SunInterior = { rooms: ROOMS, min: [0, 0, 0], max: [16, 2.5, 4], portals: [] };
    const seen: ReflectionView = {
      mode: 'box',
      lit: true,
      eye: true,
      interior,
      at: [1, 1.6, 1],
      moving: false,
      background: '#ffffff',
      rig: {},
      emitters: [],
    };
    const scene = new Scene();
    expect(reflections.update(scene, { ...seen, baked: true })).toBe(true);
    expect(reflectionUniforms.reflectionWeight.value).toBe(0);
    expect(reflectionUniforms.reflectionBox.value).toBe(1);
    expect(reflections.update(scene, { ...seen, baked: false })).toBe(false);
    expect(roomCubeUniforms.roomReflections.value).toBe(0);
    expect(reflectionUniforms.reflectionWeight.value).toBe(1);
    expect(reflections.update(scene, { ...seen, mode: 'studio', baked: true })).toBe(false);
    expect(at.length).toBeGreaterThan(0);
    reflections.dispose();
  });
});
