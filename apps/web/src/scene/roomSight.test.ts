import {
  Box3,
  Group,
  BufferAttribute,
  BufferGeometry,
  Mesh,
  PerspectiveCamera,
  Vector2,
  Vector3,
} from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import type { LampRoom } from '../lighting/lamps';
import { drawFarBy, FAR_HOOKS } from '../graphics/farDetail';
import { transform } from '../builder/drawList';
import { box as part } from '../catalog/parts';
import { furnitureMerger } from './furnitureBatches';
import { partBatches } from './PartsMesh';
import { pieceShown, roomDraw, roomsTouched } from './roomSight';
import type { VisibilityRooms } from './roomVisibility';

const room = (id: string, x0: number, x1: number): LampRoom => ({
  id,
  levelId: 'level',
  outline: [
    [x0, 0],
    [x1, 0],
    [x1, 4],
    [x0, 4],
  ],
  floor: 0,
  ceiling: 2.5,
});

const rooms = [room('west', 0, 4), room('east', 4.2, 8)];
const apart: VisibilityRooms = { rooms, portals: [], windows: [], stairs: [] };
const box = (x0: number, x1: number) => new Box3(new Vector3(x0, 0, 1), new Vector3(x1, 1, 2));

const PIECES = [
  { box: box(1, 2), near: [0, 3] as const },
  { box: box(6, 7), near: [3, 3] as const },
  { box: box(20, 21), near: [6, 3] as const },
  { box: box(3.5, 4.6), near: [9, 3] as const },
];

function merged() {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(12 * 3), 3));
  geometry.setIndex(new BufferAttribute(new Uint16Array([...Array(12).keys()]), 1));
  geometry.userData = { pieces: PIECES };
  return geometry;
}

const renderer = { getDrawingBufferSize: (v: Vector2) => v.set(1280, 800) };

function looking(from: [number, number, number], at: [number, number, number]) {
  const camera = new PerspectiveCamera(60, 1.6, 0.05, 100);
  camera.position.set(...from);
  camera.lookAt(new Vector3(...at));
  camera.updateMatrixWorld();
  return camera;
}

function drawn(geometry: BufferGeometry, camera: PerspectiveCamera): number[] {
  const mesh = new Mesh(geometry);
  FAR_HOOKS.onBeforeRender.call(
    mesh,
    renderer as never,
    undefined as never,
    camera,
    geometry,
    mesh.material as never,
    new Group(),
  );
  const index = geometry.index;
  const shown = index ? [...index.array.slice(0, index.count)] : [];
  FAR_HOOKS.onAfterRender.call(
    mesh,
    renderer as never,
    undefined as never,
    camera,
    geometry,
    mesh.material as never,
    new Group(),
  );
  return shown;
}

afterEach(() => drawFarBy(undefined));

describe('the furniture of rooms the view cannot see', () => {
  it('names the rooms a piece reaches into, none for a piece outside every room', () => {
    expect(PIECES.map((p) => roomsTouched(p.box, rooms))).toEqual([
      ['west'],
      ['east'],
      [],
      ['west', 'east'],
    ]);
    expect(pieceShown([], new Set())).toBe(true);
    expect(pieceShown(['west', 'east'], new Set(['east']))).toBe(true);
    expect(pieceShown(['west'], new Set(['east']))).toBe(false);
  });

  it('is left out of the view camera’s draw, and the full index is back after it', () => {
    const geometry = merged();
    const full = geometry.index;
    const camera = looking([2, 1.6, 3], [2, 1.6, 0]);
    drawFarBy(roomDraw(apart, camera));
    expect(drawn(geometry, camera)).toEqual([0, 1, 2, 6, 7, 8, 9, 10, 11]);
    expect(geometry.index).toBe(full);
    expect(geometry.index?.count).toBe(12);
  });

  it('is drawn for every other camera: the reflections, the probes and a second view', () => {
    const geometry = merged();
    const view = looking([2, 1.6, 3], [2, 1.6, 0]);
    drawFarBy(roomDraw(apart, view));
    expect(drawn(geometry, looking([2, 1.6, 3], [2, 1.6, 0]))).toHaveLength(12);
  });

  it('is drawn again once the view stops culling or stands outside every room', () => {
    const geometry = merged();
    const camera = looking([2, 1.6, 3], [2, 1.6, 0]);
    drawFarBy(roomDraw(apart, camera));
    expect(drawn(geometry, camera)).toHaveLength(9);
    camera.position.set(30, 1.6, 3);
    camera.updateMatrixWorld();
    expect(drawn(geometry, camera)).toHaveLength(12);
    camera.position.set(2, 1.6, 3);
    camera.updateMatrixWorld();
    expect(drawn(geometry, camera)).toHaveLength(9);
    drawFarBy(undefined);
    expect(drawn(geometry, camera)).toHaveLength(12);
  });

  it('is drawn when its room is reached through an opening in the view', () => {
    const geometry = merged();
    const door = {
      rooms: ['west', 'east'] as const,
      corners: [
        [4.1, 0, 1.5],
        [4.1, 0, 2.5],
        [4.1, 2, 2.5],
        [4.1, 2, 1.5],
      ] as const,
    };
    const camera = looking([2, 1.6, 2], [6, 1.6, 2]);
    drawFarBy(roomDraw({ ...apart, portals: [door] }, camera));
    expect(drawn(geometry, camera)).toHaveLength(12);
  });

  it('tells the lamps the rooms its camera sees, as the camera moves, and none outside every room', () => {
    const camera = looking([2, 1.6, 3], [2, 1.6, 0]);
    const sight = roomDraw(apart, camera);
    expect([...(sight.seen() ?? [])]).toEqual(['west']);
    camera.position.set(6, 1.6, 3);
    expect([...(sight.seen() ?? [])]).toEqual(['east']);
    camera.position.set(30, 1.6, 3);
    expect(sight.seen()).toBeUndefined();
  });

  it('frees its cut index with the merged mesh, before the renderer lets go of the geometry', () => {
    const body = partBatches([part([0, 0.25, 0], [1, 0.5, 1], '#888888', 'body')]);
    const [merged] = furnitureMerger().of(
      [1, 6].flatMap((x) => body.map((batch) => ({ batch, matrix: transform([x, 0, 2], 0) }))),
    );
    if (!merged) throw new Error('nothing merged');
    const { geometry } = merged;
    const freed: string[] = [];
    geometry.addEventListener('dispose', () => freed.push(...Object.keys(geometry.attributes)));
    const camera = looking([2, 1.6, 3], [2, 1.6, 0]);
    drawFarBy(roomDraw(apart, camera));
    const full = geometry.index?.count ?? 0;
    expect(drawn(geometry, camera).length).toBe(full / 2);
    geometry.dispose();
    expect(freed).toContain('__roomsNear');
  });
});
