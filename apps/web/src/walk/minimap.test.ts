import { HomeModel } from '@my-home/shared';
import { describe, expect, it } from 'vitest';
import realHomeJson from '../../../../data/homes/home.json';
import { buildHome } from '../builder/buildHome';
import { createContext } from '../editor/operations';
import { furniture } from '../catalog/furniture';
import { mockHome } from '../test/fixtures';
import type { Vec2 } from '../geom/types';
import {
  fitView,
  fromMap,
  groundLevelId,
  MAP_MARGIN,
  MAP_SIZE,
  mapBox,
  mapRotation,
  minimapLevels,
  screenToMap,
  toMap,
  type MapView,
} from './minimap';
import { buildWalkWorld, placeAt, standAt } from './world';

const mockScene = buildHome(mockHome);
const mockLevels = minimapLevels(
  mockScene,
  createContext(mockHome, furniture).plans,
  groundLevelId(mockScene, 0),
);

describe('minimap plan data', () => {
  it('has every level with its rooms, walls, doors and windows', () => {
    expect([...mockLevels.keys()]).toEqual(['souterrain', 'ground-floor', 'first-floor']);
    const souterrain = mockLevels.get('souterrain')!;
    expect(souterrain.rooms.map((r) => r.name)).toEqual([
      'Hallway',
      'Living room',
      'Bedroom',
      'Kitchen',
      'Bathroom',
    ]);
    const hallway = souterrain.rooms[0]!;
    expect(hallway.label[0]).toBeGreaterThan(-0.5);
    expect(hallway.label[0]).toBeLessThan(1.5);
    expect(souterrain.walls.length).toBeGreaterThan(4);
    expect(souterrain.doors.length).toBeGreaterThan(0);
    expect(souterrain.windows.length).toBeGreaterThan(0);
    expect(souterrain.bounds.min[0]).toBeLessThanOrEqual(-5);
    expect(souterrain.bounds.max[0]).toBeGreaterThanOrEqual(5);
  });

  it('shows the stair on both levels it joins, and fences only on the ground level', () => {
    const home = HomeModel.parse(structuredClone(realHomeJson));
    const scene = buildHome(home);
    const ground = groundLevelId(scene, home.terrain.groundElevation.value);
    const levels = minimapLevels(scene, createContext(home, furniture).plans, ground);
    const [stair] = scene.stairs;
    for (const id of [stair!.levelId, stair!.toLevelId]) {
      expect(levels.get(id)!.stairs.find((s) => s.id === stair!.id)).toMatchObject({
        fromLevelId: stair!.levelId,
        toLevelId: stair!.toLevelId,
        steps: expect.arrayContaining([expect.any(Array)]) as unknown,
      });
    }
    const withFences = [...levels.values()].filter((l) => l.fences.length + l.gates.length > 0);
    expect(withFences.map((l) => l.levelId)).toEqual(scene.fences.length > 0 ? [ground] : []);
  });
});

describe('minimap maths', () => {
  it('turns the map so the figure looks up, or so true north is up', () => {
    expect(mapRotation('heading', Math.PI / 2, 30)).toBeCloseTo(90);
    expect(mapRotation('north', Math.PI / 2, 30)).toBe(-30);
    const view: MapView = { center: [0, 0], scale: 10, rotation: 90 };
    const [u, v] = toMap(view, [-1, 0]);
    expect(u).toBeCloseTo(0);
    expect(v).toBeCloseTo(-10);
    const north: MapView = { center: [0, 0], scale: 10, rotation: -30 };
    const rad = (30 * Math.PI) / 180;
    const [nu, nv] = toMap(north, [Math.sin(rad), -Math.cos(rad)]);
    expect(nu).toBeCloseTo(0);
    expect(nv).toBeCloseTo(-10);
  });

  it('fits a level into a wide box, turned as the map is, with a margin', () => {
    expect(mapBox(2)).toEqual([2 * MAP_SIZE, MAP_SIZE]);
    expect(mapBox(0.5)).toEqual([MAP_SIZE, 2 * MAP_SIZE]);
    expect(mapBox(0)).toEqual([MAP_SIZE, MAP_SIZE]);
    const house: Vec2[] = [
      [0, 0],
      [10, 0],
      [10, 4],
      [0, 4],
    ];
    const flat = fitView(house, 0, [200, 100]);
    expect(flat.center).toEqual([5, 2]);
    expect(flat.scale).toBeCloseTo(
      Math.min((200 - 2 * MAP_MARGIN) / 10, (100 - 2 * MAP_MARGIN) / 4),
    );
    const upright = fitView(house, 90, [200, 100]);
    expect(upright.center[0]).toBeCloseTo(5);
    expect(upright.center[1]).toBeCloseTo(2);
    expect(upright.scale).toBeCloseTo((100 - 2 * MAP_MARGIN) / 10);
    for (const corner of house) {
      const [u, v] = toMap(upright, corner);
      expect(Math.abs(u)).toBeLessThanOrEqual(100);
      expect(Math.abs(v)).toBeLessThanOrEqual(50 - MAP_MARGIN + 1e-9);
    }
  });

  it('finds the plan point of a tap', () => {
    const view: MapView = { center: [3, -2], scale: 4, rotation: 37 };
    const back = fromMap(view, toMap(view, [5.5, 1.25]));
    expect(back[0]).toBeCloseTo(5.5);
    expect(back[1]).toBeCloseTo(1.25);
    const box = { left: 10, top: 20, width: 300, height: 200 };
    expect(screenToMap(box, 160, 120)).toEqual([0, 0]);
    expect(screenToMap(box, 260, 220)).toEqual([MAP_SIZE / 2, MAP_SIZE / 2]);
    expect(screenToMap({ ...box, width: 0 }, 1, 1)).toBeUndefined();
  });
});

describe('standAt (a tap on the map)', () => {
  const world = buildWalkWorld(mockHome, mockScene);
  it('sets the figure down on a free spot of the floor, and nowhere else', () => {
    expect(standAt(world, [0.5, 0], -1.2)).toMatchObject({
      x: 0.5,
      z: 0,
      y: -1.2,
      levelId: 'souterrain',
    });
    const inWall = standAt(world, [-0.5, -2], -1.2);
    expect(inWall === undefined || Math.abs(inWall.x + 0.5) >= 0.2).toBe(true);
    expect(placeAt(world, [40, 40], -1.2)).toBeUndefined();
    expect(standAt(world, [40, 40], -1.2)).toBeUndefined();
  });
});
