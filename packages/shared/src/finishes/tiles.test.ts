import { describe, expect, it } from 'vitest';
import { finishCuts } from './definitions/cuts';
import { finishListing } from './listing';
import { LEAST_STAGGER, rowPitch, stagger, tileLayout, tilePitch, tilesProblem } from './tiles';
import type { FinishTiles } from './types';

function the<T>(value: T | undefined): T {
  if (value === undefined) throw new Error('missing');
  return value;
}

const TILES: FinishTiles = {
  sourceMetres: 1.83,
  length: 0.9,
  width: 0.225,
  joint: 0.0035,
  perRow: 2,
  rows: 8,
  jointColor: '#d1e3ff',
};

describe('a tile layout', () => {
  const layout = tileLayout(TILES, 'tile.test');

  it('fills one repeat: rows of tiles each followed by its joint', () => {
    expect(layout.width).toBeCloseTo(2 * 0.9035, 9);
    expect(layout.height).toBeCloseTo(8 * 0.2285, 9);
    expect(layout.tiles).toHaveLength(16);
    for (let row = 0; row < 8; row++) {
      const [a, b] = layout.tiles.slice(row * 2, row * 2 + 2);
      expect(the(a).y).toBeCloseTo(row * rowPitch(TILES), 9);
      expect(the(b).y).toBe(the(a).y);
      expect(the(b).x - the(a).x).toBeCloseTo(tilePitch(TILES), 9);
      expect(the(a).x).toBeGreaterThanOrEqual(0);
      expect(the(a).x).toBeLessThan(tilePitch(TILES));
    }
  });

  it('shifts each row by its own amount, its end joints at least 15 cm from the next row’s, top to bottom too', () => {
    const offsets = layout.tiles.filter((_, i) => i % 2 === 0).map((t) => t.x);
    offsets.forEach((offset, row) => {
      const next = the(offsets[(row + 1) % offsets.length]);
      expect(stagger(offset, next, tilePitch(TILES))).toBeGreaterThanOrEqual(LEAST_STAGGER);
    });
    expect(new Set(offsets.map((o) => o.toFixed(3))).size).toBe(8);
  });

  it('cuts every tile from its own patch inside the source', () => {
    for (const { from } of layout.tiles) {
      expect(from[0]).toBeGreaterThanOrEqual(0);
      expect(from[0] + TILES.width).toBeLessThanOrEqual(TILES.sourceMetres);
      expect(from[1]).toBeGreaterThanOrEqual(0);
      expect(from[1] + TILES.length).toBeLessThanOrEqual(TILES.sourceMetres);
    }
    expect(new Set(layout.tiles.map((t) => t.from.join())).size).toBe(16);
  });

  it('is the same for the same seed, and another for another', () => {
    expect(tileLayout(TILES, 'tile.test')).toEqual(layout);
    expect(tileLayout(TILES, 'tile.other')).not.toEqual(layout);
  });

  it('measures the stagger round the repeat', () => {
    expect(stagger(0.1, 0.8, 0.9)).toBeCloseTo(0.2, 9);
    expect(stagger(0.8, 0.1, 0.9)).toBeCloseTo(0.2, 9);
    expect(stagger(0.3, 0.3, 0.9)).toBe(0);
  });
});

describe('the oak-look tile', () => {
  it('is 22.5 by 90 cm tiles with 3.5 mm joints, cut from an oak veneer, its repeat the tiles’ own', () => {
    const finish = the(finishListing.find((f) => f.id === 'tile.oak-look'));
    expect(finish.source?.assetId).toBe('oak_veneer_01');
    expect(finishCuts['tile.oak-look']?.tiles).toEqual(TILES);
    expect(finish.tileSize).toBeCloseTo(TILES.perRow * tilePitch(TILES), 9);
    expect(finish.tileHeight).toBeCloseTo(TILES.rows * rowPitch(TILES), 9);
  });
});

describe('the checks of a tiled source', () => {
  const tiles: FinishTiles = {
    sourceMetres: 1,
    length: 0.6,
    width: 0.2,
    joint: 0.004,
    perRow: 1,
    rows: 2,
    jointColor: '#cccccc',
  };
  const repeat = { tileSize: 0.604, tileHeight: 0.408 };
  const problem = (rest: Partial<FinishTiles>, finish = repeat) =>
    tilesProblem({ ...tiles, ...rest }, finish);

  it('passes tiles that fit the source and a repeat that is their own', () => {
    expect(problem({})).toBeUndefined();
    for (const [id, cut] of Object.entries(finishCuts)) {
      const finish = the(finishListing.find((f) => f.id === id));
      expect(finish.texture, id).toBeDefined();
      if (cut.tiles) expect(tilesProblem(cut.tiles, finish), id).toBeUndefined();
    }
  });

  it('names what is wrong', () => {
    expect(problem({ width: 0.7 })).toMatch('no wider than long and fits the source');
    expect(problem({ length: 1.2 })).toMatch('no wider than long and fits the source');
    expect(problem({ joint: 0 })).toMatch('at most 1 cm');
    expect(problem({ rows: 1.5 })).toMatch('are counts');
    expect(problem({ length: 0.25, width: 0.1 })).toMatch('long enough to stagger');
    expect(problem({ jointColor: 'grey' })).toMatch('#rrggbb');
    expect(problem({}, { ...repeat, tileSize: 1 })).toMatch('the tiles and joints of one row');
    expect(problem({}, { tileSize: 0.604, tileHeight: 0.5 })).toMatch('the rows and their joints');
  });
});

describe('a phone colour quality', () => {
  it('is a WebP quality from 40 to 90 where a cut sets one', () => {
    const set = Object.entries(finishCuts).flatMap(([id, cut]) =>
      cut.phoneColorQuality === undefined ? [] : [[id, cut.phoneColorQuality] as const],
    );
    expect(set).toEqual([['tile.oak-look', 60]]);
    for (const [id, q] of set) expect(Number.isInteger(q) && q >= 40 && q <= 90, id).toBe(true);
  });
});
