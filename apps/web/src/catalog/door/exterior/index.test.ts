import { catalog, effectiveParams } from '@my-home/shared';
import { describe, expect, it } from 'vitest';
import { pieces } from '../../registry';
import type { Part, PieceContext } from '../../types';

const found = <T>(value: T | undefined, what: string): T => {
  if (value === undefined) throw new Error(`no ${what}`);
  return value;
};

const partsOf = (overrides: object, ctx: PieceContext) => {
  const type = found(catalog.get('door.exterior'), 'type');
  const piece = found(pieces.get('door.exterior'), 'piece');
  return piece.parts(effectiveParams(type, overrides).values, ctx);
};

const zRange = (parts: readonly Part[]): [number, number] => {
  const frame = parts.filter((p) => p.role === 'frame');
  return [
    Math.min(...frame.map((p) => p.center[2] - p.size[2] / 2)),
    Math.max(...frame.map((p) => p.center[2] + p.size[2] / 2)),
  ];
};

describe('the frame of an exterior door', () => {
  const door = { leaf: 'three-pane', openAmount: 0 };

  it('stands in the middle of the wall by default', () => {
    const [from, to] = zRange(
      partsOf(door, { width: 1, height: 2.1, wallDepth: 0.36, outside: 1 }),
    );
    expect(from + to).toBeCloseTo(0, 6);
  });

  it.each([1, -1] as const)(
    'stands at the inside face, a niche outside (outside %i)',
    (outside) => {
      const ctx = { width: 1, height: 2.1, wallDepth: 0.36, outside };
      const [from, to] = zRange(partsOf({ ...door, frameAt: 'inside' }, ctx));
      const inside = outside === 1 ? from : to;
      const outer = outside === 1 ? to : from;
      expect(inside).toBeCloseTo((-outside * ctx.wallDepth) / 2, 6);
      expect(outside * outer).toBeLessThan(ctx.wallDepth / 2 - 0.2);
    },
  );
});
