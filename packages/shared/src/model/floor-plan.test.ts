import { describe, expect, it } from 'vitest';
import { splitWall } from './floor-plan';

describe('splitWall', () => {
  it('returns one full span for a wall without openings', () => {
    expect(splitWall(4, 2.5, [])).toEqual([{ part: 'full', from: 0, to: 4, bottom: 0, top: 2.5 }]);
  });

  it('cuts a door and a window out of a wall', () => {
    const spans = splitWall(4, 2.5, [
      { offset: 2.5, width: 1, sill: 1, height: 1 },
      { offset: 0.5, width: 1, sill: 0, height: 2 },
    ]);
    expect(spans).toEqual([
      { part: 'full', from: 0, to: 0.5, bottom: 0, top: 2.5 },
      { part: 'above', from: 0.5, to: 1.5, bottom: 2, top: 2.5 },
      { part: 'full', from: 1.5, to: 2.5, bottom: 0, top: 2.5 },
      { part: 'below', from: 2.5, to: 3.5, bottom: 0, top: 1 },
      { part: 'above', from: 2.5, to: 3.5, bottom: 2, top: 2.5 },
      { part: 'full', from: 3.5, to: 4, bottom: 0, top: 2.5 },
    ]);
  });

  it('omits empty spans for full-height openings flush with the wall ends', () => {
    expect(splitWall(1, 2, [{ offset: 0, width: 1, sill: 0, height: 2 }])).toEqual([]);
  });
});
