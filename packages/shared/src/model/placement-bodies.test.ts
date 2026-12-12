import { describe, expect, it } from 'vitest';
import { PlacementState } from './history';
import { CreatePlacementBody, Placement, UpdatePlacementBody } from './userdata';

const create = { typeId: 'furniture.bed', levelId: 'souterrain', position: { x: -3, z: 2.5 } };
const AT = '2026-12-01T10:00:00.000Z';
const placement = {
  id: 'souterrain-bed-1',
  homeId: 'mock-home',
  typeId: 'furniture.bed',
  name: 'Bed',
  levelId: 'souterrain',
  roomId: 'souterrain-bedroom',
  position: { x: -3, z: 2.5 },
  rotationY: 0,
  mounting: 'floor',
  elevation: 0,
  params: {},
  version: 1,
  createdAt: AT,
  updatedAt: AT,
  trash: null,
};

describe('the placement bodies', () => {
  it('take no roomId: the room is derived from the position', () => {
    expect(CreatePlacementBody.safeParse({ ...create, roomId: 'souterrain-bedroom' }).success).toBe(
      false,
    );
    expect(UpdatePlacementBody.safeParse({ version: 1, roomId: null }).success).toBe(false);
    expect(CreatePlacementBody.safeParse(create).success).toBe(true);
  });

  it('take no elevation under the ceiling', () => {
    for (const body of [create, { version: 1 }]) {
      const schema = 'version' in body ? UpdatePlacementBody : CreatePlacementBody;
      expect(schema.safeParse({ ...body, mounting: 'ceiling', elevation: 1 }).success).toBe(false);
      expect(schema.safeParse({ ...body, mounting: 'ceiling', elevation: 0 }).success).toBe(true);
      expect(schema.safeParse({ ...body, mounting: 'ceiling' }).success).toBe(true);
      expect(schema.safeParse({ ...body, mounting: 'wall', elevation: 1.2 }).success).toBe(true);
    }
  });
});

describe('a placement', () => {
  it('keeps its trash as one pair', () => {
    const trash = { removedAt: AT, purgeAt: '2026-12-31T10:00:00.000Z' };
    expect(Placement.parse({ ...placement, trash }).trash).toEqual(trash);
    expect(Placement.safeParse({ ...placement, trash: { removedAt: AT } }).success).toBe(false);
    expect(Placement.safeParse({ ...placement, trash: undefined }).success).toBe(false);
  });

  it('and its state hang at the ceiling with no elevation', () => {
    const ceiling = { ...placement, mounting: 'ceiling' };
    expect(Placement.safeParse({ ...ceiling, elevation: 0 }).success).toBe(true);
    expect(Placement.safeParse({ ...ceiling, elevation: 1 }).success).toBe(false);
    expect(
      PlacementState.safeParse({ params: {}, mounting: 'ceiling', elevation: 2 }).success,
    ).toBe(false);
    expect(PlacementState.safeParse({ params: {}, mounting: 'wall', elevation: 2 }).success).toBe(
      true,
    );
  });
});
