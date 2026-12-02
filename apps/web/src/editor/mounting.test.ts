import type { HomeModel } from '@my-home/shared';
import { describe, expect, it } from 'vitest';
import { furniture } from '../catalog/furniture';
import { accepted, editorItem, mockHome, reasonOf } from '../test/fixtures';
import { elevationOfItem, mountingOfItem, type EditorItem } from './item';
import {
  collisions,
  createContext,
  createItem,
  duplicateItem,
  heightRange,
  issuesOf,
  mountHeightOf,
  moveItem,
  setElevation,
  setMounting,
} from './operations';

const ctx = createContext(mockHome, furniture);
const kitchen = { levelId: 'souterrain', roomId: 'souterrain-kitchen' };

const place = (typeId: string, items: EditorItem[] = [], id = typeId) =>
  accepted(createItem(ctx, items, { id, typeId, ...kitchen }));

describe('wall- and ceiling-mounted items', () => {
  it('hangs a new wall cabinet on a wall at its type’s height', () => {
    const cabinet = place('kitchen.wall-cabinet');
    expect(cabinet).toMatchObject({
      mounting: 'wall',
      elevation: 1.33,
      roomId: 'souterrain-kitchen',
    });
    expect(issuesOf(ctx, cabinet)).toMatchObject({ offWall: false, aboveCeiling: false });
    expect(heightRange(ctx, cabinet)).toEqual({ bottom: 1.33, top: 1.33 + 0.68 });
    const light = place('fixture.downlight');
    expect(light.mounting).toBe('ceiling');
    expect(light.elevation).toBeUndefined();
    expect(mountHeightOf(ctx, light)).toBe(2.5);
    const bed = accepted(
      createItem(ctx, [], { id: 'b', typeId: 'furniture.bed', levelId: 'souterrain' }),
    );
    expect('mounting' in bed || 'elevation' in bed).toBe(false);
  });

  it('moves a wall piece along its wall and onto the nearest wall, never off one', () => {
    const cabinet = editorItem({
      typeId: 'kitchen.wall-cabinet',
      mounting: 'wall',
      elevation: 1.33,
      ...kitchen,
      position: { x: 3, z: -3.675 },
    });
    const along = accepted(moveItem(ctx, [], cabinet, [4, -3.2]));
    expect(along.position.x).toBeCloseTo(4);
    expect(along.position.z).toBeCloseTo(-3.675);
    expect(along.rotationY).toBeCloseTo(0);
    const turned = accepted(moveItem(ctx, [], cabinet, [1.9, -1.5]));
    expect(turned.position.x).toBeCloseTo(1.56 + 0.35 / 2);
    expect(Math.abs(turned.rotationY)).toBeCloseTo(Math.PI / 2);
    expect(issuesOf(ctx, turned).offWall).toBe(false);
    expect(reasonOf(moveItem(ctx, [], cabinet, [3.3, -1.7]))).toBe(
      'A wall cabinet on a wall stays on one: no wall within 100.0 cm of there',
    );
  });

  it('a wall cabinet above a base cabinet does not collide; one lowered into it does', () => {
    const base = { ...place('kitchen.base-cabinet'), position: { x: 3.2, z: -3.55 }, rotationY: 0 };
    const cabinet = editorItem({
      id: 'wall',
      typeId: 'kitchen.wall-cabinet',
      mounting: 'wall',
      elevation: 1.33,
      ...kitchen,
      position: { x: 3.2, z: -3.675 },
    });
    expect(collisions(ctx, [base, cabinet]).size).toBe(0);
    expect(reasonOf(setElevation(ctx, [base, cabinet], cabinet, 0.5))).toBe(
      `The wall cabinet overlaps ${base.id} (kitchen.base-cabinet) in plan and height`,
    );
    const lowered = { ...cabinet, elevation: 0.5 };
    expect([...collisions(ctx, [base, lowered]).keys()].sort()).toEqual([base.id, lowered.id]);
  });

  it('sets the height in whole centimetres up to the ceiling, never under one, and flags it above', () => {
    const cabinet = place('kitchen.wall-cabinet');
    const raised = (to: number) => accepted(setElevation(ctx, [], cabinet, to));
    expect(raised(1.4567).elevation).toBe(1.46);
    expect(raised(-1).elevation).toBeUndefined();
    const high = raised(2);
    expect(high.elevation).toBe(1.82);
    expect(issuesOf(ctx, high).aboveCeiling).toBe(false);
    expect(issuesOf(ctx, { ...cabinet, elevation: 2 }).aboveCeiling).toBe(true);
    const light = place('fixture.downlight');
    expect(reasonOf(setElevation(ctx, [], light, 1))).toBe(
      'A piece under the ceiling hangs at the ceiling',
    );
  });

  it('switches between the floor and a wall', () => {
    const cabinet = place('kitchen.wall-cabinet');
    const floor = accepted(setMounting(ctx, [cabinet], cabinet, 'floor'));
    expect([mountingOfItem(floor), elevationOfItem(floor)]).toEqual(['floor', 0]);
    expect(reasonOf(setMounting(ctx, [cabinet], cabinet, 'ceiling'))).toBe(
      'A wall cabinet cannot be mounted under the ceiling',
    );
    const shelf = editorItem({
      typeId: 'furniture.storage-shelf',
      ...kitchen,
      position: { x: 3, z: -3.2 },
    });
    const hung = accepted(setMounting(ctx, [shelf], shelf, 'wall'));
    expect(hung.mounting).toBe('wall');
    expect(issuesOf(ctx, hung).offWall).toBe(false);
    const middle = { ...shelf, position: { x: 3.3, z: -1.7 } };
    const moved = accepted(setMounting(ctx, [middle], middle, 'wall'));
    expect(moved).toMatchObject({ mounting: 'wall', roomId: 'souterrain-kitchen' });
    expect(issuesOf(ctx, moved).offWall).toBe(false);
    const bare = createContext({ ...mockHome, walls: [] }, furniture);
    expect(reasonOf(setMounting(bare, [middle], middle, 'wall'))).toBe(
      'No free place on a wall of Kitchen for a storage shelf with bins',
    );
  });

  it('duplicates a wall piece next to it on the same wall, at the same height', () => {
    const cabinet = place('kitchen.wall-cabinet');
    const copy = accepted(duplicateItem(ctx, [cabinet], cabinet, 'copy'));
    expect(copy).toMatchObject({ mounting: 'wall', elevation: 1.33, rotationY: cabinet.rotationY });
    expect(
      Math.hypot(copy.position.x - cabinet.position.x, copy.position.z - cabinet.position.z),
    ).toBeCloseTo(0.7);
    expect(collisions(ctx, [cabinet, copy]).size).toBe(0);
  });

  it('hangs a ceiling piece at a lowered ceiling and keeps a piece from moving under one too low', () => {
    const lowered = {
      ...mockHome,
      ceilings: [
        {
          id: 'box',
          name: 'Box',
          levelId: 'souterrain',
          outline: [
            [1.5, -1],
            [5, -1],
            [5, 0.5],
            [1.5, 0.5],
          ].map(([x, z]) => ({
            x: { value: x!, source: 'mock' },
            z: { value: z!, source: 'mock' },
          })),
          height: { value: 2, source: 'mock' },
        },
      ],
    } as HomeModel;
    const low = createContext(lowered, furniture);
    const light = editorItem({ typeId: 'fixture.downlight', mounting: 'ceiling', ...kitchen });
    expect(mountHeightOf(low, { ...light, position: { x: 3, z: -2 } })).toBe(2.5);
    expect(mountHeightOf(low, { ...light, position: { x: 3, z: 0 } })).toBe(2);
    const cabinet = editorItem({
      typeId: 'kitchen.wall-cabinet',
      mounting: 'wall',
      elevation: 1.4,
      ...kitchen,
      position: { x: 4.85 - 0.35 / 2, z: -2 },
      rotationY: -Math.PI / 2,
    });
    expect(reasonOf(moveItem(low, [], cabinet, [4.8, 0]))).toMatch(
      /^The wall cabinet .* reaches above the ceiling at 200\.0 cm$/,
    );
    expect(accepted(moveItem(low, [], cabinet, [4.8, -2.5])).position.z).toBeCloseTo(-2.5);
  });
});
