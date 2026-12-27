import { describe, expect, it } from 'vitest';
import { catalog } from '../catalog/catalog';
import { SPOT_REACH } from '../catalog/spots';
import { isSeat, placementSpots } from './agent-spots';

const placed = (typeId: string, rotationY: number, params: Record<string, unknown> = {}) => ({
  id: 'p',
  typeId,
  levelId: 'ground-floor',
  position: { x: 1, z: 2 },
  rotationY,
  params,
});

describe('placementSpots', () => {
  it('turns and moves the spots of the type with the placement', () => {
    const [spot, ...rest] = placementSpots(placed('furniture.bookshelf', Math.PI / 2));
    expect(rest).toEqual([]);
    expect(spot).toMatchObject({
      id: 'p:1',
      placementId: 'p',
      levelId: 'ground-floor',
      yaw: Math.PI / 2,
      posture: 'stand',
      activity: 'browse',
    });
    expect(spot?.x).toBeCloseTo(1 + 0.16 + SPOT_REACH);
    expect(spot?.z).toBeCloseTo(2);
  });

  it('reads the effective values: a reading desk is for reading', () => {
    expect(placementSpots(placed('furniture.desk', 0))[0]?.activity).toBe('code');
    expect(placementSpots(placed('furniture.desk', 0, { use: 'reading' }))[0]?.activity).toBe(
      'read',
    );
  });

  it('has none for a type without spots or an unknown type', () => {
    expect(placementSpots(placed('furniture.rug', 0))).toEqual([]);
    expect(placementSpots(placed('furniture.unknown', 0))).toEqual([]);
  });
});

describe('isSeat', () => {
  it.each([
    ['furniture.chair', true],
    ['furniture.armchair', true],
    ['furniture.sofa', true],
    ['furniture.desk', false],
    ['furniture.conference-table', false],
  ])('%s is a seat: %s', (id, seat) => {
    const type = catalog.get(id);
    expect(type && isSeat(type)).toBe(seat);
  });
});
