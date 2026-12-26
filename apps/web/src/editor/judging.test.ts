import type { CheckedPiece } from '@my-home/shared';
import { describe, expect, it, vi } from 'vitest';
import { furniture } from '../catalog/furniture';
import { accepted, editorItem, mockHome, reasonOf } from '../test/fixtures';
import { toPiece } from './item';
import { collisions, createContext, defaultSettings, moveItem } from './operations';

const bed = editorItem({ id: 'bed', position: { x: -3, z: 2.5 } });
const chair = editorItem({ id: 'chair', typeId: 'furniture.chair', position: { x: -1, z: 0.5 } });
const lamp = editorItem({
  id: 'lamp',
  typeId: 'furniture.chair',
  position: { x: -3.6, z: -1.8 },
  elevation: 0.4,
});

describe('the piece the check reads for an item', () => {
  it('is made once per item, and again for a changed copy', () => {
    const piece = toPiece(bed);
    expect(toPiece(bed)).toBe(piece);
    expect(piece).toMatchObject({ id: 'bed', typeId: bed.typeId, position: bed.position });
    expect(toPiece({ ...bed })).not.toBe(piece);
  });
});

describe('judging a move', () => {
  it('asks the check about the item that moves and those that need support, with the others as they were', () => {
    const ctx = createContext(mockHome, furniture);
    const asked = vi.spyOn(ctx.check, 'issues');
    const items = [bed, chair, lamp];
    const moved = accepted(moveItem(ctx, items, chair, [-1.2, 0.6]));
    const again = accepted(moveItem(ctx, [bed, moved, lamp], moved, [-1.4, 0.6]));
    expect(again.position).not.toEqual(chair.position);
    expect(asked).toHaveBeenCalled();
    for (const [pieces, options] of asked.mock.calls) {
      expect(options?.only).toEqual(['chair', 'lamp']);
      const stayed = (pieces as CheckedPiece[]).filter((piece) => piece.id !== 'chair');
      expect(stayed).toEqual([toPiece(bed), toPiece(lamp)]);
      expect(stayed[0]).toBe(toPiece(bed));
      expect(stayed[1]).toBe(toPiece(lamp));
    }
  });

  it('gives the collision flags the pieces the move was judged with', () => {
    const ctx = createContext(mockHome, furniture);
    const asked = vi.spyOn(ctx.check, 'issues');
    const moved = accepted(moveItem(ctx, [bed, chair], chair, [-1.2, 0.6]));
    const judged = asked.mock.calls.flatMap(([pieces]) => [...pieces]);
    asked.mockClear();
    collisions(ctx, [bed, moved]);
    const flagged = asked.mock.calls.flatMap(([pieces]) => [...pieces]);
    expect(flagged).toHaveLength(2);
    for (const piece of flagged) expect(judged).toContain(piece);
  });

  it('refuses a move that leaves a raised piece floating, and names the moved piece first when it is in the way itself', () => {
    const free = createContext(mockHome, furniture, {
      ...defaultSettings,
      grid: false,
      wallSnap: false,
    });
    const base = editorItem({
      id: 'base',
      typeId: 'kitchen.base-cabinet',
      position: { x: 3, z: -3.55 },
    });
    const onTop = editorItem({
      id: 'on-top',
      typeId: 'appliance.microwave',
      position: { x: 3, z: -3.55 },
      elevation: 0.9,
    });
    const inTheWay = editorItem({ id: 'in-the-way', position: { x: 3, z: -1.5 } });
    expect(reasonOf(moveItem(free, [onTop, base], base, [3, -1.5]))).toMatch(/floats 90\.0 cm/);
    const both = reasonOf(moveItem(free, [onTop, inTheWay, base], base, [3, -1.5]));
    expect(both).toMatch(/^The base cabinet run overlaps in-the-way /);
    expect(both).not.toMatch(/floats/);
  });
});
