import { HomeModel, rectangle } from '@my-home/shared';
import { describe, expect, it } from 'vitest';
import { furniture } from '../catalog/furniture';
import { accepted, editorItem, mockHome, reasonOf } from '../test/fixtures';
import type { EditorItem } from './item';
import {
  collisions,
  createContext,
  createItem,
  defaultSettings,
  duplicateItem,
  hasIssues,
  heightRange,
  issuesOf,
  localFootprint,
  loosePose,
  mountHeightOf,
  moveItem,
  movePiece,
  relocateItem,
  rotateItem,
  setElevation,
  setMounting,
  turnPiece,
  UNKNOWN_SIZE,
  worldFootprints,
  type ItemIssues,
} from './operations';

const ctx = createContext(mockHome, furniture);
const free = createContext(mockHome, furniture, {
  ...defaultSettings,
  grid: false,
  wallSnap: false,
});
const measured = (value: number) => ({ value, source: 'measured' as const });
const corner = (x: number, z: number) => ({ x: measured(x), z: measured(z) });
const kitchenCeiling = (height: number) =>
  createContext(
    HomeModel.parse({
      ...mockHome,
      ceilings: [
        {
          id: 'kitchen-low',
          name: 'Kitchen · lowered',
          levelId: 'souterrain',
          outline: [corner(1.5, -4), corner(5, -4), corner(5, 0.5), corner(1.5, 0.5)],
          height: measured(height),
        },
      ],
    }),
    furniture,
    free.settings,
  );

const pose = (item: EditorItem) => ({
  x: item.position.x,
  z: item.position.z,
  rotationY: item.rotationY,
  elevation: item.elevation,
});
const piece = (id: string, typeId: string, x: number, z: number, extra: Partial<EditorItem> = {}) =>
  editorItem({ id, typeId, position: { x, z }, ...extra });
const microwave = piece('micro', 'appliance.microwave', 4, -1, { elevation: 0.9 });
const wallCabinet = piece('shelf', 'kitchen.wall-cabinet', 3, -3.675, {
  mounting: 'wall',
  elevation: 1.33,
});
const BACK_WALL_Z = -3.6750000000000003;

describe('a raised piece rests on the highest surface under it that leaves room below the ceiling', () => {
  const base = piece('base', 'kitchen.base-cabinet', 2.8, -3.55);
  const printer = piece('printer', 'furniture.printer-cabinet', 2.8, -3.04);
  const wardrobe = piece('wardrobe', 'furniture.wardrobe', 2.8, -3.55);

  it('stands on the higher of two surfaces, and on the lower one alone', () => {
    const both = accepted(moveItem(free, [base, printer, microwave], microwave, [2.8, -3.25]));
    expect(pose(both)).toEqual({ x: 2.8, z: -3.25, rotationY: 0, elevation: 0.9 });
    const lower = accepted(moveItem(free, [printer, microwave], microwave, [2.8, -3.04]));
    expect(lower.elevation).toBe(0.63);
  });

  it('stands on a surface that leaves just its height to the ceiling, and on none that leaves less', () => {
    expect(
      accepted(moveItem(kitchenCeiling(2.28), [wardrobe, microwave], microwave, [2.8, -3.55]))
        .elevation,
    ).toBe(2);
    const under = moveItem(kitchenCeiling(2.27), [wardrobe, microwave], microwave, [2.8, -3.55]);
    expect(accepted(under).position).toEqual({ x: 2.8, z: -1 });
    const blocked = moveItem(kitchenCeiling(2.27), [wardrobe], microwave, [2.8, -3.55]);
    expect(reasonOf(blocked) ?? '').not.toMatch(/ceiling/);
  });
});

describe('the second coffee table turns and moves relative to the set', () => {
  const tables = editorItem({
    typeId: 'furniture.coffee-table-pair',
    position: { x: -2.75, z: -1.5 },
    rotationY: 0,
  });

  it.each([
    [90, 90, Math.PI / 2],
    [-90, -90, -Math.PI / 2],
    [180, 180, Math.PI],
    [-180, 180, Math.PI],
  ])('turns by %i° to a turn of %i°, the set staying put', (degrees, turn, rotation) => {
    const turned = accepted(turnPiece(free, [], tables, (degrees * Math.PI) / 180));
    expect(pose(turned)).toEqual(pose(tables));
    expect(turned.params).toEqual({ sideTurn: turn });
    const turnedTo = loosePose(free, turned)?.rotationY ?? Number.NaN;
    expect(Math.cos(turnedTo)).toBeCloseTo(Math.cos(rotation));
    expect(Math.sin(turnedTo)).toBeCloseTo(Math.sin(rotation));
  });

  it('slides along the free axis when the way out of the room is blocked, and refuses a move nowhere', () => {
    expect(loosePose(free, tables)).toEqual({ center: [-3.55, -1.5], rotationY: 0 });
    expect(accepted(movePiece(free, [], tables, [-6, -1])).params).toEqual({
      sideX: -0.8,
      sideZ: 0.5,
    });
    expect(reasonOf(movePiece(free, [], tables, [2.25, -1.5]))).toMatch(/stands in the wall/);
  });

  it('has no loose piece on a type without one', () => {
    expect(loosePose(free, editorItem())).toBeUndefined();
    expect(loosePose(free, editorItem({ typeId: 'furniture.unknown' }))).toBeUndefined();
    expect(reasonOf(turnPiece(free, [], editorItem(), 1))).toBe(
      'A bed has no piece that moves on its own',
    );
  });
});

describe('a piece on a wall', () => {
  it('stays on its wall within the margin, and changes wall beyond it', () => {
    const kept = accepted(moveItem(free, [], wallCabinet, [4.6, -3.5]));
    expect(pose(kept)).toEqual({ x: 4.51, z: BACK_WALL_Z, rotationY: 0, elevation: 1.33 });
    const switched = accepted(moveItem(free, [], wallCabinet, [4.7, -3.2]));
    expect(switched.position).toEqual({ x: 4.675, z: -3.2 });
    expect(switched.rotationY).toBeCloseTo(-Math.PI / 2);
  });

  it('refuses a move away from every wall', () => {
    expect(reasonOf(moveItem(free, [], wallCabinet, [3, -2.5]))).toBe(
      'A wall cabinet on a wall stays on one: no wall within 100.0 cm of there',
    );
  });

  it('is off its wall when it hangs where no wall is behind it', () => {
    expect(issuesOf(free, { ...wallCabinet, position: { x: 3, z: -3.83 } }).offWall).toBe(true);
    expect(issuesOf(free, wallCabinet).offWall).toBe(false);
  });
});

describe('the grid', () => {
  it('snaps a move and a new piece with the grid on, and not with it off', () => {
    const snapping = { ...ctx, settings: { ...ctx.settings, wallSnap: false } };
    expect(accepted(moveItem(snapping, [], editorItem(), [-2.73, 2.31])).position).toEqual({
      x: -2.7,
      z: 2.3,
    });
    expect(accepted(moveItem(free, [], editorItem(), [-2.73, 2.31])).position).toEqual({
      x: -2.73,
      z: 2.31,
    });
    const chair = {
      id: 'n',
      typeId: 'furniture.chair',
      levelId: 'souterrain',
      roomId: 'souterrain-kitchen',
    };
    expect(accepted(createItem(ctx, [], chair)).position).toEqual({ x: 3.3, z: -1.7 });
    expect(accepted(createItem(free, [], chair)).position).toEqual({ x: 3.25, z: -1.75 });
  });

  it('turns by the rotation step, or by a quarter turn when there is none', () => {
    const eighth = { ...ctx, settings: { ...ctx.settings, rotationStep: Math.PI / 4 } };
    expect(accepted(rotateItem(eighth, [], editorItem(), 1)).rotationY).toBeCloseTo(Math.PI / 4);
  });
});

describe('changing how a piece is mounted', () => {
  const chair = piece('chair', 'furniture.chair', -3, 2.5);

  it('hangs a floor piece on the nearest wall with a free place, keeping its height', () => {
    const hung = accepted(setMounting(free, [], chair, 'wall'));
    expect(hung).toMatchObject({ mounting: 'wall', roomId: 'souterrain-hallway' });
    expect(hung.position.x).toBeCloseTo(-0.19);
    expect(hung.position.z).toBe(0);
    expect(hung.rotationY).toBeCloseTo(Math.PI / 2);
    const resting = { ...microwave, position: { x: 3, z: -1 }, elevation: 0.63 };
    expect(accepted(setMounting(free, [], resting, 'wall')).elevation).toBe(0.63);
  });

  it('keeps a piece that already is mounted so, and refuses a mounting its type has not', () => {
    expect(setMounting(free, [], chair, 'floor')).toEqual({ ok: true, item: chair });
    expect(reasonOf(setMounting(free, [], chair, 'ceiling'))).toBe(
      'A chair cannot be mounted under the ceiling',
    );
    const lamp = piece('lamp', 'fixture.downlight', -3, 2.5, { mounting: 'ceiling' });
    expect(reasonOf(setMounting(free, [], lamp, 'floor'))).toBe(
      'A downlight cannot be mounted on the floor',
    );
    expect(
      reasonOf(setMounting(free, [], editorItem({ typeId: 'furniture.unknown' }), 'wall')),
    ).toBe('Type "furniture.unknown" is not in the catalogue');
  });

  it('hangs a ceiling piece just under the ceiling it hangs from', () => {
    const lamp = piece('lamp', 'fixture.downlight', -3, 2.5, { mounting: 'ceiling' });
    expect(heightRange(free, lamp)).toEqual({ bottom: 2.45, top: 2.5 });
    expect(mountHeightOf(free, lamp)).toBe(2.5);
    const lowered = heightRange(kitchenCeiling(2.2), { ...lamp, position: { x: 3, z: -1 } });
    expect(lowered.bottom).toBeCloseTo(2.15);
    expect(lowered.top).toBe(2.2);
    expect(mountHeightOf(free, microwave)).toBe(0.9);
    expect(heightRange(free, microwave)).toEqual({ bottom: 0.9, top: 0.9 + 0.28 });
  });
});

describe('a duplicate', () => {
  const chairAt = (x: number, z: number) => piece('chair', 'furniture.chair', x, z);

  it.each([
    [-4.5, 3.5, -3.9, 2.9],
    [-1, 3.5, -1.6, 2.9],
    [-4.5, 1.5, -3.9, 2.1],
    [-1, 1.5, -1.6, 2.1],
  ])('of a chair at %d, %d goes diagonally into the room, to %d, %d', (x, z, cx, cz) => {
    const chair = chairAt(x, z);
    const copy = accepted(duplicateItem(free, [chair], chair, 'copy'));
    expect(pose(copy)).toEqual({ x: cx, z: cz, rotationY: 0, elevation: undefined });
    expect(copy).toMatchObject({ id: 'copy', name: '', roomId: 'souterrain-bedroom' });
  });

  it('of a wall piece goes along its wall, to whichever side is free', () => {
    const copy = accepted(duplicateItem(free, [wallCabinet], wallCabinet, 'copy'));
    expect(pose(copy)).toEqual({ x: 3.7, z: BACK_WALL_Z, rotationY: 0, elevation: 1.33 });
    const right = { ...wallCabinet, id: 'right', position: { x: 3.7, z: -3.675 } };
    const left = { ...wallCabinet, id: 'left', position: { x: 2.3, z: -3.675 } };
    expect(
      accepted(duplicateItem(free, [wallCabinet, right], wallCabinet, 'copy')).position.x,
    ).toBe(2.3);
    expect(
      accepted(duplicateItem(free, [wallCabinet, right, left], wallCabinet, 'copy')).position.x,
    ).toBe(4.51);
  });

  it('goes elsewhere when nothing is free next to the original', () => {
    const bed = editorItem({ id: 'bed', position: { x: -2.75, z: 2.5 } });
    expect(pose(accepted(duplicateItem(free, [bed], bed, 'copy')))).toEqual({
      x: -4,
      z: -0.25,
      rotationY: 0,
      elevation: undefined,
    });
  });
});

describe('what the editor shows of a piece', () => {
  const flags: (keyof ItemIssues)[] = [
    'unknownType',
    'missingLevel',
    'missingRoom',
    'offWall',
    'aboveCeiling',
  ];
  const none: ItemIssues = {
    unknownType: false,
    missingLevel: false,
    missingRoom: false,
    offWall: false,
    aboveCeiling: false,
  };

  it.each(flags)('has issues when %s is set, and none without a flag', (flag) => {
    expect(hasIssues({ ...none, [flag]: true })).toBe(true);
    expect(hasIssues(none)).toBe(false);
  });

  it('misses no room it never named', () => {
    expect(issuesOf(free, editorItem()).missingRoom).toBe(false);
  });

  it('has the footprint of an unknown size when its type is unknown', () => {
    const unknown = editorItem({ typeId: 'furniture.unknown', position: { x: 1, z: 2 } });
    expect(localFootprint(free, unknown)).toEqual(
      rectangle(UNKNOWN_SIZE.width, UNKNOWN_SIZE.depth),
    );
    expect(worldFootprints(free, unknown)).toEqual([
      rectangle(UNKNOWN_SIZE.width, UNKNOWN_SIZE.depth).map(([x, z]) => [x + 1, z + 2]),
    ]);
    expect(heightRange(free, unknown)).toEqual({ bottom: 0, top: UNKNOWN_SIZE.height });
  });

  it('lists only overlaps and walls among its collisions, with exactly what it hits', () => {
    const a = editorItem({ id: 'a' });
    const b = editorItem({ id: 'b', position: { x: -2.5, z: 2.5 } });
    const c = editorItem({ id: 'c', position: { x: -3, z: 1 } });
    const found = collisions(free, [a, b, c]);
    expect(found.get('b')).toEqual({ itemIds: ['a', 'c'], wallIds: [] });
    expect(found.get('c')?.wallIds).toEqual(['souterrain-wall-living-bedroom']);
    expect(collisions(free, [{ ...microwave, elevation: 1.3 }]).size).toBe(0);
  });

  it('refuses a height that is no number, and every operation on a level that is gone', () => {
    expect(reasonOf(setElevation(free, [], microwave, Number.NaN))).toBe(
      'The height is a number of centimetres',
    );
    const orphan = editorItem({ levelId: 'attic' });
    const gone = 'Level "attic" is not in the home';
    expect(reasonOf(duplicateItem(free, [orphan], orphan, 'copy'))).toBe(gone);
    expect(reasonOf(setMounting(free, [orphan], orphan, 'wall'))).toBe(gone);
    expect(reasonOf(relocateItem(free, [orphan], orphan, 'attic'))).toBe(gone);
  });
});
