import { HomeModel, HomeSeed } from '@my-home/shared';
import { viewerScene } from '@my-home/shared/viewer';
import { describe, expect, it } from 'vitest';
import realHomeJson from '../../../../data/homes/home.json';
import realSeedJson from '../../../../data/homes/home.seed.json';
import { viewFrame } from '../views/named';
import { loadScene } from './load';
import { angleSide, frameCamera, shotFor } from './shots';

const model = HomeModel.parse(structuredClone(realHomeJson));
const seed = HomeSeed.parse(structuredClone(realSeedJson));
const loaded = loadScene(
  viewerScene({
    model,
    placements: seed.placements.map((p) => ({
      ...p,
      roomId: null,
      mounting: p.mounting ?? 'floor',
      elevation: p.elevation ?? 0,
    })),
    openingParams: new Map(),
  }),
);
if (loaded.kind !== 'ready') throw new Error(`not loaded: ${loaded.kind}`);
const { scene } = loaded;
const KITCHEN = 'souterrain-kitchen';
const FRIDGE = 'souterrain-fridge-freezer-1';
const ASPECT = 4 / 3;
const away = (a: readonly number[], b: readonly number[]) =>
  Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!);

describe('where the camera stands for a capture', () => {
  const apartment = shotFor(scene, { kind: 'apartment' }, ASPECT)!;

  it("the apartment: the cutaway's own frame, with its own cut", () => {
    expect(apartment.cut).toBeUndefined();
    expect(apartment.camera).toEqual(frameCamera(viewFrame(scene.base, scene.view), ASPECT));
    expect(apartment.camera.fov).toBe(20);
    expect(apartment.camera.position[1]).toBeGreaterThan(apartment.camera.target[1]);
  });

  it('a room: nearer than the apartment, looking at the room, and none for a room that is not there', () => {
    const room = shotFor(scene, { kind: 'room', roomId: KITCHEN }, ASPECT)!;
    const floor = scene.rooms.find((r) => r.id === KITCHEN)!.floor;
    expect(room.camera.target).toEqual([floor.labelAt[0], floor.y + 1.2, floor.labelAt[2]]);
    expect(away(room.camera.position, room.camera.target)).toBeLessThan(
      away(apartment.camera.position, apartment.camera.target),
    );
    expect(
      shotFor(scene, { kind: 'room', roomId: 'ground-floor-interior' }, ASPECT),
    ).toBeUndefined();
  });

  it('the angles: from the corners in turn, clockwise seen from above, each with the cut for its side', () => {
    const shots = [0, 1, 2, 3].map((index) =>
      shotFor(scene, { kind: 'angle', index, count: 4 }, ASPECT)!,
    );
    expect(shots[0]!.camera.position.map((v) => Math.round(v * 1000))).toEqual(
      apartment.camera.position.map((v) => Math.round(v * 1000)),
    );
    const [cx, , cz] = apartment.camera.target;
    const bearing = (shot: (typeof shots)[number]) =>
      Math.atan2(shot.camera.position[2] - cz!, shot.camera.position[0] - cx!);
    for (let i = 1; i < 4; i++) {
      const turned = ((bearing(shots[i]!) - bearing(shots[i - 1]!)) / Math.PI) * 180;
      expect(((turned % 360) + 360) % 360).toBeCloseTo(90, 3);
      expect(shots[i]!.camera.target).toEqual(apartment.camera.target);
      expect(shots[i]!.camera.position[1]).toBeGreaterThan(0);
    }
    expect(shots.map((s) => s.cut)).toEqual([0, 1, 2, 3].map((i) => angleSide(i, 4)));
    expect(angleSide(2, 4).map((v) => Math.round(v * 1e6))).toEqual(
      angleSide(0, 4).map((v) => Math.round(-v * 1e6)),
    );
    expect(angleSide(4, 4)).toEqual(angleSide(0, 4));
    const two = [0, 1].map((index) => shotFor(scene, { kind: 'angle', index, count: 2 }, ASPECT)!);
    expect(Math.abs(((bearing(two[1]!) - bearing(two[0]!)) / Math.PI) * 180)).toBeCloseTo(180, 3);
    const inRoom = shotFor(scene, { kind: 'angle', index: 1, count: 4, roomId: KITCHEN }, ASPECT)!;
    expect(inRoom.camera.target[0]).not.toBe(apartment.camera.target[0]);
    expect(
      shotFor(scene, { kind: 'angle', index: 0, count: 4, roomId: 'no-room' }, ASPECT),
    ).toBeUndefined();
  });

  it('the cut for an angle lowers the walls towards that camera', () => {
    const front = scene.cutFor(angleSide(0, 4));
    const back = scene.cutFor(angleSide(2, 4));
    const tops = (drawn: typeof front) =>
      drawn.shown.walls.map((w) => `${w.wallId}:${w.size[1].toFixed(2)}`).join(' ');
    expect(tops(front)).toBe(
      scene.shown.walls.map((w) => `${w.wallId}:${w.size[1].toFixed(2)}`).join(' '),
    );
    expect(tops(back)).not.toBe(tops(front));
    expect(scene.cutFor(angleSide(2, 4))).toBe(back);
    expect(scene.cutFor('none').shown).toBe(scene.base);
    expect(scene.cutFor('none').furniture.length).toBeGreaterThanOrEqual(scene.furniture.length);
    expect(scene.cutFor('none').furniture.filter((f) => f.mounting === 'ceiling')).toEqual([]);
  });

  it('from above: over the middle, looking straight down, the whole floor in the picture', () => {
    const top = shotFor(scene, { kind: 'top' }, ASPECT)!;
    const [px, py, pz] = top.camera.position;
    const [tx, ty, tz] = top.camera.target;
    expect(Math.abs(px - tx)).toBeLessThan(0.001);
    expect(Math.abs(pz - tz)).toBeLessThan(0.1);
    expect(py - ty).toBeGreaterThan(10);
    expect(top.cut).toBeUndefined();
    const room = shotFor(scene, { kind: 'top', roomId: KITCHEN }, ASPECT)!;
    expect(room.camera.position[1]).toBeLessThan(py);
    expect(shotFor(scene, { kind: 'top', roomId: 'no-room' }, ASPECT)).toBeUndefined();
  });

  it('a piece: a close-up of furniture in the cut scene, of a window or door with whole walls', () => {
    const fridge = shotFor(scene, { kind: 'piece', useId: FRIDGE }, ASPECT)!;
    const item = scene.furniture.find((f) => f.id === FRIDGE)!;
    expect(fridge.cut).toBeUndefined();
    expect(fridge.camera.fov).toBe(30);
    expect(fridge.camera.target).toEqual([
      item.position[0],
      item.position[1] + item.size.height / 2,
      item.position[2],
    ]);
    expect(away(fridge.camera.position, fridge.camera.target)).toBeLessThan(12);
    const door = scene.base.openings.find((o) => o.type !== 'window')!;
    const shot = shotFor(scene, { kind: 'piece', useId: door.id }, ASPECT)!;
    expect(shot.cut).toBe('none');
    expect(shot.camera.target).toEqual(door.center);
    expect(shotFor(scene, { kind: 'piece', useId: 'no-such-piece' }, ASPECT)).toBeUndefined();
  });
});
