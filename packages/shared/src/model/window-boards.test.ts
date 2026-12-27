import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { HomeModel } from './home-model';
import { createGeometryCheck, type CheckedPiece } from './placement-check';
import { boundsOf } from './plan-maths';
import { placementRoomAt, WINDOW_BOARD_RISE, windowBoards } from './window-boards';

const home = HomeModel.parse(
  JSON.parse(readFileSync(new URL('../../../../data/homes/home.json', import.meta.url), 'utf8')),
);
const found = <T>(value: T | undefined, what: string): T => {
  if (value === undefined) throw new Error(`the home has ${what}`);
  return value;
};
const opening = (id: string) =>
  found(
    home.openings.find((o) => o.id === id),
    id,
  );
const kitchen = () =>
  found(
    windowBoards(home, 'souterrain').find((b) => b.id === KITCHEN),
    `a board on ${KITCHEN}`,
  );
const KITCHEN = 'window-souterrain-kitchen-north';
const ROOM_FACE = -10.47;

describe('window boards', () => {
  it('lies in the window niche, from the frame to just past the wall’s room face, at the sill', () => {
    const board = kitchen();
    const { min, max } = boundsOf(board.polygon);
    expect(board.top).toBeCloseTo(opening(KITCHEN).sill.value + WINDOW_BOARD_RISE, 6);
    expect(max[1]).toBeCloseTo(ROOM_FACE + 0.03, 6);
    expect(min[1]).toBeLessThan(ROOM_FACE - 0.2);
    expect(max[0] - min[0]).toBeCloseTo(opening(KITCHEN).width.value + 0.06, 6);
  });

  it('carries a pot in the niche, which then counts as in the room', () => {
    const board = kitchen();
    const check = createGeometryCheck(home);
    const pot: CheckedPiece = {
      id: 'pot',
      typeId: 'furniture.house-plant',
      levelId: 'souterrain',
      position: { x: 10.9, z: ROOM_FACE - 0.15 },
      rotationY: 0,
      elevation: board.top,
      params: { diameter: 0.12 },
    };
    const rules = (p: CheckedPiece) => check.issues([p]).map((i) => i.rule);
    expect(rules(pot)).toEqual([]);
    expect(rules({ ...pot, elevation: board.top + 0.1 })).toEqual(['room', 'support']);
    expect(rules({ ...pot, elevation: undefined })).toEqual(['room', 'wall']);
    expect(check.restingHeights([], pot)).toEqual([board.top]);
    const inRoom = { ...pot, position: { x: 10.9, z: ROOM_FACE + 0.05 } };
    expect(check.restingHeights([], inRoom)).toEqual([]);
  });

  it('puts a piece on a window board into the room in front of the window', () => {
    const inNiche = { x: 10.9, z: ROOM_FACE - 0.15 };
    expect(placementRoomAt(home, 'souterrain', inNiche)?.id).toBe('souterrain-kitchen');
    expect(placementRoomAt(home, 'souterrain', { x: 10, z: ROOM_FACE - 0.15 })).toBeNull();
    expect(placementRoomAt(home, null, inNiche)).toBeNull();
  });
});
