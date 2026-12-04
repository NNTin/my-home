import type { EditorItem } from './item';
import { describe, expect, it } from 'vitest';
import { furniture } from '../catalog/furniture';
import { accepted, editorItem, mockHome, reasonOf } from '../test/fixtures';
import {
  collisions,
  createContext,
  createItem,
  defaultSettings,
  duplicateItem,
  issuesOf,
  loosePose,
  moveItem,
  movePiece,
  relocateItem,
  rotateItem,
  setElevation,
  turnPiece,
} from './operations';

const ctx = createContext(mockHome, furniture);
const free = createContext(mockHome, furniture, {
  ...defaultSettings,
  grid: false,
  wallSnap: false,
});

describe('editor operations', () => {
  it('places a new item in the chosen room, avoiding other items', () => {
    const first = accepted(
      createItem(ctx, [], {
        id: 'a',
        typeId: 'furniture.bed',
        levelId: 'souterrain',
        roomId: 'souterrain-bedroom',
      }),
    );
    expect(first).toMatchObject({
      roomId: 'souterrain-bedroom',
      rotationY: 0,
      params: {},
      name: '',
    });
    const second = accepted(
      createItem(ctx, [first], {
        id: 'b',
        typeId: 'furniture.bed',
        levelId: 'souterrain',
        roomId: 'souterrain-bedroom',
      }),
    );
    expect(collisions(ctx, [first, second]).size).toBe(0);
  });

  it('moves with grid snapping and recomputes the room', () => {
    const bed = editorItem({ roomId: 'souterrain-bedroom' });
    const moved = accepted(
      moveItem({ ...ctx, settings: { ...ctx.settings, wallSnap: false } }, [], bed, [-2.73, 2.31]),
    );
    expect(moved.position.x).toBeCloseTo(-2.7);
    expect(moved.position.z).toBeCloseTo(2.3);
    const chair = editorItem({ typeId: 'furniture.chair', roomId: 'souterrain-bedroom' });
    const intoHall = accepted(
      moveItem(free, [], { ...chair, position: { x: -0.9, z: 2.45 } }, [0.5, 2.45]),
    );
    expect(intoHall.roomId).toBe('souterrain-hallway');
  });

  it('snaps to walls when moving', () => {
    const moved = accepted(moveItem(ctx, [], editorItem(), [-4, 2.2]));
    expect(moved.position.x).toBeCloseTo(-4.05);
    expect(moved.position.z).toBeCloseTo(2.06);
    expect(collisions(ctx, [moved]).size).toBe(0);
  });

  it('sizes an item from its params: a wider bed snaps and collides with its own footprint', () => {
    const wide = { width: 1.8 };
    expect(accepted(moveItem(ctx, [], editorItem(), [-4, 2.2])).position.x).toBeCloseTo(-4.05);
    expect(
      accepted(moveItem(ctx, [], editorItem({ params: wide }), [-4, 2.2])).position.x,
    ).toBeCloseTo(-3.95);
    const pair = (params: EditorItem['params']) => [
      editorItem({ id: 'a', params, position: { x: -3.6, z: 2.06 } }),
      editorItem({ id: 'b', params, position: { x: -1.9, z: 2.06 } }),
    ];
    expect(collisions(ctx, pair({})).size).toBe(0);
    expect([...collisions(ctx, pair(wide)).keys()].sort()).toEqual(['a', 'b']);
  });

  it('keeps items inside the apartment', () => {
    const moved = accepted(moveItem(free, [], editorItem(), [-8, 2.5]));
    expect(moved.position).toEqual({ x: -3, z: 2.5 });
  });

  it('rotates in steps, or by 90° when rotation is free', () => {
    const turned = (c: typeof ctx, rotationY: number, steps: number) =>
      accepted(rotateItem(c, [], editorItem({ rotationY }), steps)).rotationY;
    expect(turned(ctx, 0, 1)).toBeCloseTo(Math.PI / 2);
    expect(turned(ctx, 0.2, -1)).toBeCloseTo(-Math.PI / 2);
    const freeRotation = { ...ctx, settings: { ...ctx.settings, rotationStep: 0 } };
    expect(turned(freeRotation, 0, 1)).toBeCloseTo(Math.PI / 2);
  });

  it('duplicates next to the original without overlapping it', () => {
    const chair = editorItem({ typeId: 'furniture.chair', position: { x: -3, z: 2.5 } });
    const copy = accepted(duplicateItem(ctx, [chair], chair, 'copy'));
    expect(copy.id).toBe('copy');
    expect(copy.typeId).toBe('furniture.chair');
    expect(collisions(ctx, [chair, copy]).size).toBe(0);
  });

  it('flags overlapping items and walls', () => {
    const a = editorItem({ id: 'a' });
    const b = editorItem({ id: 'b', position: { x: -2.5, z: 2.5 } });
    const c = editorItem({ id: 'c', position: { x: -3, z: 1 } });
    const found = collisions(ctx, [a, b, c]);
    expect(found.get('a')?.itemIds).toEqual(expect.arrayContaining(['b', 'c']));
    expect(found.get('c')?.wallIds).toContain('souterrain-wall-living-bedroom');
  });

  it('flags items whose type, level or room no longer exists, without dropping them', () => {
    expect(issuesOf(ctx, editorItem({ roomId: 'souterrain-bedroom' }))).toEqual({
      unknownType: false,
      missingLevel: false,
      missingRoom: false,
      offWall: false,
      aboveCeiling: false,
    });
    expect(issuesOf(ctx, editorItem({ typeId: 'furniture.piano', roomId: 'gone' }))).toEqual({
      unknownType: true,
      missingLevel: false,
      missingRoom: true,
      offWall: false,
      aboveCeiling: false,
    });
    const orphan = editorItem({ levelId: 'attic', roomId: 'attic-room' });
    expect(issuesOf(ctx, orphan)).toMatchObject({ missingLevel: true, missingRoom: true });
    expect(collisions(ctx, [orphan]).size).toBe(0);
    expect(reasonOf(moveItem(ctx, [], orphan, [0, 0]))).toBe('Level "attic" is not in the home');

    const rescued = accepted(relocateItem(ctx, [], orphan, 'souterrain', 'souterrain-bedroom'));
    expect(rescued).toMatchObject({ levelId: 'souterrain', roomId: 'souterrain-bedroom' });
    expect(issuesOf(ctx, rescued).missingLevel).toBe(false);
  });

  it('refuses a move into a wall or another piece, with the reason, and leaves a chair under a table', () => {
    const bed = editorItem({ id: 'bed', position: { x: -3, z: 2.9 } });
    expect(reasonOf(moveItem(free, [], bed, [-3, 1.3]))).toBe(
      'The bed stands in the wall souterrain-wall-living-bedroom',
    );
    const sofa = editorItem({ id: 'sofa', typeId: 'furniture.sofa', position: { x: -2.6, z: -2 } });
    const other = editorItem({ id: 'other', position: { x: -2.6, z: -0.2 } });
    expect(reasonOf(moveItem(free, [sofa, other], other, [-2.6, -1.6]))).toMatch(
      /^The bed overlaps sofa \(furniture\.sofa\) in plan and height$/,
    );
    const table = editorItem({
      id: 'table',
      typeId: 'furniture.dining-table',
      position: { x: -2.6, z: -2 },
    });
    const chair = editorItem({
      id: 'chair',
      typeId: 'furniture.chair',
      position: { x: -2.6, z: -0.5 },
    });
    expect(accepted(moveItem(free, [table, chair], chair, [-2.6, -1.7])).position.z).toBe(-1.7);
  });

  it('slides along a wall when the way is blocked on one axis, and duplicates to a free place when none is next to it', () => {
    const bed = editorItem({ id: 'bed', position: { x: -3, z: 2.5 } });
    const slid = accepted(moveItem(free, [], bed, [-3.4, 0.9]));
    expect(slid.position).toEqual({ x: -3.4, z: 2.5 });
    const copy = accepted(duplicateItem(ctx, [bed], bed, 'copy'));
    expect(collisions(ctx, [bed, copy]).size).toBe(0);
  });

  it('lets a piece that already stands wrong move, as long as it adds no new problem', () => {
    const sofa = editorItem({ id: 'sofa', typeId: 'furniture.sofa', position: { x: -2.6, z: -2 } });
    const onIt = editorItem({ id: 'bed', position: { x: -2.6, z: -1.8 } });
    expect(collisions(free, [sofa, onIt]).size).toBe(2);
    expect(accepted(moveItem(free, [sofa, onIt], onIt, [-2.6, -1.6])).position.z).toBe(-1.6);
    expect(reasonOf(moveItem(free, [sofa, onIt], onIt, [-2.6, 0.2]))).toBe(
      'The bed stands in the wall souterrain-wall-living-bedroom',
    );
    expect(
      collisions(free, [sofa, accepted(moveItem(free, [sofa, onIt], onIt, [-2.6, 2.8]))]).size,
    ).toBe(0);
  });

  it('refuses a rotation into a wall and a place where nothing fits', () => {
    const bed = accepted(moveItem(ctx, [], editorItem(), [-4, 2.2]));
    expect(reasonOf(rotateItem(ctx, [], bed, 1))).toMatch(
      /^The bed reaches 5\.0 cm out of Bedroom/,
    );
    const bare = createContext({ ...mockHome, rooms: [], walls: [] }, furniture);
    expect(
      reasonOf(
        createItem(bare, [], { id: 'a', typeId: 'furniture.nothing', levelId: 'souterrain' }),
      ),
    ).toBe('Type "furniture.nothing" is not a piece of furniture in the catalogue');
  });

  it('a raised piece rests on what is under it, or comes down to the floor', () => {
    const base = editorItem({
      id: 'base',
      typeId: 'kitchen.base-cabinet',
      position: { x: 3, z: -3.55 },
    });
    const microwave = accepted(
      createItem(ctx, [], { id: 'm', typeId: 'appliance.microwave', levelId: 'souterrain' }),
    );
    expect(microwave.elevation).toBeUndefined();
    const onTop = accepted(moveItem(free, [base, microwave], microwave, [3, -3.55]));
    expect(onTop.elevation).toBe(0.9);
    expect(accepted(moveItem(free, [base, onTop], onTop, [3, -1.5])).elevation).toBeUndefined();
    expect(reasonOf(setElevation(free, [base, onTop], onTop, 1.3))).toMatch(/floats 130\.0 cm/);
  });
});

describe('the piece that moves on its own', () => {
  const tables = editorItem({
    typeId: 'furniture.coffee-table-pair',
    roomId: 'souterrain-living-room',
    position: { x: -2.75, z: -1.5 },
    rotationY: Math.PI / 2,
  });

  it('moves the second table by its offset, the set stays where it is', () => {
    const moved = accepted(movePiece(free, [], tables, [-2.75, -0.4]));
    expect(moved.position).toEqual(tables.position);
    expect(moved.rotationY).toBe(tables.rotationY);
    expect(moved.params).toEqual({ sideX: -1.1, sideZ: 0 });
    expect(loosePose(free, moved)!.center[1]).toBeCloseTo(-0.4);
  });

  it('turns the second table in whole degrees relative to the set', () => {
    const turned = accepted(turnPiece(free, [], tables, tables.rotationY + Math.PI / 4));
    expect(turned.params).toEqual({ sideTurn: 45 });
    expect(accepted(turnPiece(free, [], tables, tables.rotationY - Math.PI)).params).toEqual({
      sideTurn: 180,
    });
  });

  it('keeps the second table inside the room', () => {
    const flat = { ...tables, rotationY: 0 };
    expect(movePiece(free, [], flat, [-6, -1.5]).ok).toBe(false);
  });

  it('refuses a type without a loose piece', () => {
    expect(reasonOf(movePiece(free, [], editorItem(), [0, 0]))).toMatch(/no piece that moves/);
  });
});
