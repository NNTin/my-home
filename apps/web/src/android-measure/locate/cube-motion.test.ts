import { type HomeModel, LevelId, PlacementId, type SeedPlacement, typeId } from '@my-home/shared';
import { describe, expect, it } from 'vitest';
import { mockHome } from '../../test/fixtures';
import { blockersOf, CUBE_RADIUS, freeSpot, isFree, moveCube } from './cube-motion';
import { homeSolids } from './home-scene';

const piece = (overrides: Partial<SeedPlacement> = {}): SeedPlacement => ({
  id: PlacementId.parse('wardrobe-1'),
  typeId: typeId('furniture.wardrobe'),
  name: 'Living room · Wardrobe',
  levelId: LevelId.parse('souterrain'),
  position: { x: -2.5, z: 0 },
  rotationY: 0,
  params: { width: 1, depth: 0.5, height: 2 },
  ...overrides,
});

const blockers = (placements: SeedPlacement[] = [], home: HomeModel = mockHome) =>
  blockersOf(homeSolids(home, placements, 'souterrain'));

const HALL_FACE = -0.5 + 0.06 + CUBE_RADIUS;

describe('the cube among walls and furniture', () => {
  it('stops at a wall and never ends beyond it, however far the hand moves', () => {
    const moved = moveCube(blockers(), { x: 0.5, z: 0 }, { x: -2, z: 0 });
    expect(moved.blocked).toBe('wall');
    expect(moved.x).toBeCloseTo(HALL_FACE, 2);
    const fast = moveCube(blockers(), { x: 0.5, z: 2 }, { x: -4.5, z: 0.2 });
    expect(fast.x).toBeGreaterThan(-0.5);
  });

  it('goes through a doorway into the next room', () => {
    const moved = moveCube(blockers(), { x: 0.5, z: -1.05 }, { x: -2, z: -1.05 });
    expect(moved).toMatchObject({ blocked: null });
    expect(moved.x).toBeCloseTo(-2, 3);
    expect(moved.z).toBeCloseTo(-1.05, 3);
  });

  it('is stopped by a window, whose wall stands below the sill', () => {
    const windowed: HomeModel = {
      ...mockHome,
      openings: mockHome.openings.map((opening) =>
        opening.id === 'souterrain-living-door'
          ? {
              ...opening,
              sill: { ...opening.sill, value: 0.9 },
              height: { ...opening.height, value: 1.1 },
            }
          : opening,
      ),
    };
    const moved = moveCube(blockers([], windowed), { x: 0.5, z: -1.05 }, { x: -2, z: -1.05 });
    expect(moved.blocked).toBe('wall');
    expect(moved.x).toBeCloseTo(HALL_FACE, 2);
  });

  it('stays inside: a door in an outside wall does not let it out', () => {
    const moved = moveCube(blockers(), { x: -2.6, z: -3 }, { x: -2.6, z: -5 });
    expect(moved.blocked).toBe('wall');
    expect(moved.z).toBeCloseTo(-4 + 0.15 + CUBE_RADIUS, 2);
  });

  it('is stopped by a piece of furniture, but not by one above it or one it can run over', () => {
    const from = { x: -2.5, z: -1.5 };
    const to = { x: -2.5, z: 1 };
    const stopped = moveCube(blockers([piece()]), from, to);
    expect(stopped.blocked).toBe('item');
    expect(stopped.z).toBeLessThan(-0.25);
    const raised = moveCube(blockers([piece({ elevation: 1.2 })]), from, { x: -2.5, z: 0.5 });
    expect(raised).toMatchObject({ blocked: null, z: 0.5 });
    const rug = piece({ typeId: typeId('furniture.rug'), params: { width: 1, depth: 0.5 } });
    expect(moveCube(blockers([rug]), from, { x: -2.5, z: 0.5 })).toMatchObject({ blocked: null });
    const gone = { ...piece(), removedAt: '2026-01-01T00:00:00.000Z' };
    expect(moveCube(blockers([gone]), from, { x: -2.5, z: 0.5 }).blocked).toBeNull();
  });

  it('slides along what stops it', () => {
    const moved = moveCube(blockers(), { x: 0.3, z: 0 }, { x: -2, z: 1.5 });
    expect(moved.blocked).toBe('wall');
    expect(moved.x).toBeCloseTo(HALL_FACE, 2);
    expect(moved.z).toBeGreaterThan(1.2);
  });

  it('starts beside a piece when the start lies inside one', () => {
    const among = blockers([piece()]);
    expect(isFree(among, { x: -2.5, z: 0 })).toBe(false);
    const spot = freeSpot(among, { x: -2.5, z: 0 });
    expect(isFree(among, spot)).toBe(true);
    expect(Math.hypot(spot.x + 2.5, spot.z)).toBeLessThan(0.8);
    expect(freeSpot(among, { x: 0.5, z: 0 })).toEqual({ x: 0.5, z: 0 });
  });
});
