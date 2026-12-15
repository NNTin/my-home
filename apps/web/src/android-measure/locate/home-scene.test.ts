import { LevelId, PlacementId, type SeedPlacement, typeId } from '@my-home/shared';
import { describe, expect, it } from 'vitest';
import { STRIDE } from '../hands/mesh';
import { mockHome } from '../../test/fixtures';
import { toXr } from './frame';
import { cubeMesh, homeSolids, homeToXr, sceneMesh } from './home-scene';

const wardrobe: SeedPlacement = {
  id: PlacementId.parse('wardrobe-1'),
  typeId: typeId('furniture.wardrobe'),
  name: 'Living room · Wardrobe',
  levelId: LevelId.parse('souterrain'),
  position: { x: -2.5, z: 0 },
  rotationY: 0,
  params: { width: 1, depth: 0.5, height: 2 },
};

describe('the home as shapes for the AR view', () => {
  it('cuts the walls at doors and windows and keeps what stands above and below', () => {
    const { walls, floors, barriers } = homeSolids(mockHome, [], 'souterrain');
    expect(floors).toHaveLength(5);
    const hall = walls.filter(({ id }) => id.startsWith('souterrain-wall-hall-west/'));
    expect(hall.some(({ bottom, top }) => bottom === 0 && top === 2.5)).toBe(true);
    expect(hall.filter(({ bottom }) => Math.abs(bottom - 2.05) < 1e-9)).toHaveLength(2);
    const back = walls.filter(({ id }) => id.startsWith('souterrain-wall-back/'));
    expect(back.every(({ outer }) => outer)).toBe(true);
    expect(back.some(({ bottom, top }) => bottom === 0 && Math.abs(top - 0.9) < 1e-9)).toBe(true);
    expect(barriers.map(({ id }) => id).sort()).toEqual([
      'souterrain-wall-back',
      'souterrain-wall-east',
      'souterrain-wall-front',
      'souterrain-wall-west',
    ]);
    expect(homeSolids(mockHome, [], 'no-such-level').walls).toEqual([]);
  });

  it('raises each placed piece from its footprint to its height, on its own level only', () => {
    const { items } = homeSolids(
      mockHome,
      [
        wardrobe,
        { ...wardrobe, id: PlacementId.parse('upstairs'), levelId: LevelId.parse('ground-floor') },
        { ...wardrobe, id: PlacementId.parse('raised'), elevation: 1.4 },
      ],
      'souterrain',
    );
    expect(items.map(({ id, bottom, top }) => [id, bottom, +top.toFixed(2)])).toEqual([
      ['wardrobe-1/0', 0, 2],
      ['raised/0', 1.4, 3.4],
    ]);
    const xs = items[0]?.polygon.map(([x]) => x) ?? [];
    expect([Math.min(...xs), Math.max(...xs)]).toEqual([-3, -2]);
  });

  it('builds triangles and edges for floors, walls, pieces and the cube', () => {
    const mesh = sceneMesh(homeSolids(mockHome, [wardrobe], 'souterrain'));
    expect(mesh.triangles.length % (STRIDE * 3)).toBe(0);
    expect(mesh.lines.length % (STRIDE * 2)).toBe(0);
    expect(mesh.triangles.length / STRIDE).toBeGreaterThan(300);
    const heights = new Set<number>();
    for (let i = 1; i < mesh.triangles.length; i += STRIDE) heights.add(mesh.triangles[i] ?? 0);
    expect([...heights]).toEqual(expect.arrayContaining([0, 0.9, 2, 2.05, 2.1, 2.5, 2.75]));
    const cube = cubeMesh({ x: 1, z: 2 }, 0.3, false);
    expect(cube.triangles.length / STRIDE).toBe(2 * 3 + 4 * 2 * 3);
    for (let i = 0; i < cube.triangles.length; i += STRIDE) {
      expect([0.85, 1.15]).toContain(cube.triangles[i]);
      expect([0, 0.3]).toContain(cube.triangles[i + 1]);
      expect([1.85, 2.15]).toContain(cube.triangles[i + 2]);
    }
  });

  it('places the home in the phone’s frame exactly as the plan transform does', () => {
    const plan = { yaw: 0.7, tx: 3.2, tz: -1.4, ty: -2.6 };
    const placed = homeToXr(plan, 0.15);
    for (const [x, y, z] of [
      [0, 0, 0],
      [4.5, 1.2, -3],
      [-2, 0.3, 7],
    ] as const) {
      const expected = toXr({ ...plan, ty: 0 }, x, y, z);
      const at = (row: number) =>
        (placed[row] ?? 0) * x +
        (placed[4 + row] ?? 0) * y +
        (placed[8 + row] ?? 0) * z +
        (placed[12 + row] ?? 0);
      expect(at(0)).toBeCloseTo(expected.x, 6);
      expect(at(1)).toBeCloseTo(expected.y + 0.15, 6);
      expect(at(2)).toBeCloseTo(expected.z, 6);
    }
  });
});
