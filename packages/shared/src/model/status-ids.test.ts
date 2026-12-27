import { describe, expect, it } from 'vitest';
import { placementStatus } from './status-ids';

describe('placementStatus', () => {
  it('names, turns and lifts the status elements of a placement', () => {
    const placed = placementStatus({
      id: 'rack',
      typeId: 'furniture.server-rack',
      levelId: 'first-floor',
      position: { x: 3, z: -7 },
      rotationY: Math.PI / 2,
      params: { servers: 2 },
    });
    expect(placed.map((s) => s.id)).toEqual(['rack/unit-2', 'rack/unit-4']);
    expect(placed[0]).toMatchObject({ placementId: 'rack', element: 'unit-2', kind: 'unit' });
    expect(placed[0]?.x).toBeCloseTo(3 + 0.5 - 0.025 + 0.003);
    expect(placed[0]?.z).toBeCloseTo(-7 + 0.3 - 0.04 - 0.03);
    expect(placed[0]?.y).toBeCloseTo(0.1 + 0.04445 + 0.006);
  });

  it('starts a wall piece at its elevation, and gives none for a type without status', () => {
    const [screen] = placementStatus({
      id: 'wall',
      typeId: 'furniture.screen-wall',
      levelId: 'first-floor',
      position: { x: 0, z: 0 },
      rotationY: 0,
      elevation: 1,
      params: {},
    });
    expect(screen?.id).toBe('wall/screen-1-1');
    expect(screen?.y).toBeCloseTo(1 + 1.1 - 0.275);
    expect(
      placementStatus({
        id: 'sofa',
        typeId: 'furniture.sofa',
        levelId: 'souterrain',
        position: { x: 0, z: 0 },
        rotationY: 0,
        params: {},
      }),
    ).toEqual([]);
  });
});
