import { catalog, effectiveParams } from '@my-home/shared';
import { describe, expect, it } from 'vitest';
import { partBatches } from '../../scene/PartsMesh';
import { pieces } from '../registry';
import type { Part, PieceContext } from '../types';

const ctx: PieceContext = { width: 0.82, height: 2, wallDepth: 0.24 };
const door = { leaf: 'solid', hingeSide: 'right', swingSide: 'left' };
const pegboard = { ...door, leafBoard: 'pegboard' };

const found = <T>(value: T | undefined, what: string): T => {
  if (value === undefined) throw new Error(`no ${what}`);
  return value;
};

const partsOf = (overrides: object) => {
  const type = found(catalog.get('door.interior'), 'type');
  const piece = found(pieces.get('door.interior'), 'piece');
  return piece.parts(effectiveParams(type, overrides).values, ctx);
};
const findBoard = (parts: readonly Part[]) =>
  parts.find((p) => p.color === '#eeeeea' && p.size[0] > 0.5 && p.size[1] > 0.5);
const boardOf = (parts: readonly Part[]) => found(findBoard(parts), 'board');
const leafOf = (parts: readonly Part[]) =>
  found(
    parts.find((p) => p.role === 'leaf'),
    'leaf',
  );

describe('a board on the leaf of an interior door', () => {
  it('is not drawn by default', () => {
    expect(partsOf(door)).toHaveLength(partsOf({ ...door, leafBoard: 'none' }).length);
    expect(findBoard(partsOf(door))).toBeUndefined();
  });

  it.each([
    ['swing', -1],
    ['other', 1],
  ])('hangs on the %s face of the closed leaf, below its top', (leafBoardSide, z) => {
    const parts = partsOf({ ...pegboard, leafBoardSide, openAmount: 0 });
    const leaf = leafOf(parts);
    const board = boardOf(parts);
    expect(Math.sign(board.center[2] - leaf.center[2])).toBe(z);
    expect(Math.abs(board.center[2] - leaf.center[2])).toBeGreaterThan(leaf.size[2] / 2);
    expect(board.center[0]).toBeCloseTo(leaf.center[0]);
    const leafTop = leaf.center[1] + leaf.size[1] / 2;
    expect(board.center[1] + board.size[1] / 2).toBeCloseTo(leafTop - 0.06);
    expect(board.size[1]).toBeCloseTo(0.6);
  });

  it.each([
    ['swing', -1],
    ['other', 1],
  ])(
    'seen from the %s face, holds its short shelf right of and above the long one',
    (leafBoardSide, z) => {
      const parts = partsOf({ ...pegboard, leafBoardSide, openAmount: 0 });
      const leaf = leafOf(parts);
      const [long, short] = parts
        .filter((p) => p.size[1] === 0.012)
        .sort((a, b) => b.size[0] - a.size[0]);
      const right = (p: Part | undefined) => z * (found(p, 'shelf').center[0] - leaf.center[0]);
      expect(right(short)).toBeGreaterThan(right(long));
      expect(right(short)).toBeGreaterThan(0);
      expect(found(short, 'shelf').center[1]).toBeGreaterThan(found(long, 'shelf').center[1]);
    },
  );

  it('stays within a leaf narrower than the board', () => {
    const parts = partsOf({ ...pegboard, openAmount: 0 });
    const leaf = leafOf(parts);
    expect(boardOf(parts).size[0]).toBeCloseTo(leaf.size[0] - 0.02);
    const wide = partsOf({ ...pegboard, openAmount: 0, leafBoardWidth: 0.6 });
    expect(boardOf(wide).size[0]).toBeCloseTo(0.6);
  });

  it('turns with the leaf when the door opens', () => {
    const parts = partsOf({ ...pegboard, openAmount: 1 });
    const leaf = leafOf(parts);
    const board = boardOf(parts);
    expect(board.rotationY).toBeCloseTo(leaf.rotationY);
    expect(Math.abs(board.center[0] - leaf.center[0])).toBeGreaterThan(leaf.size[2] / 2);
    expect(board.center[2]).toBeCloseTo(leaf.center[2], 1);
  });

  it('adds at most one mesh to the door, and stays within a piece’s triangles', () => {
    const plain = partBatches(partsOf(door));
    const boarded = partBatches(partsOf(pegboard));
    expect(boarded.length).toBeLessThanOrEqual(plain.length + 1);
    expect(boarded.reduce((n, m) => n + m.triangles, 0)).toBeLessThan(5000);
  });
});
