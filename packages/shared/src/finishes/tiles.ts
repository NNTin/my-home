import type { Finish, FinishTiles } from './types';

export interface PlacedTile {
  x: number;
  y: number;
  from: readonly [across: number, along: number];
}

export interface TileLayout {
  width: number;
  height: number;
  tiles: PlacedTile[];
}

export const LEAST_STAGGER = 0.15;

const TRIES = 200;

export function randomFrom(seed: string): () => number {
  let state = 2166136261;
  for (const char of seed) state = Math.imul(state ^ char.charCodeAt(0), 16777619);
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const tilePitch = (tiles: FinishTiles) => tiles.length + tiles.joint;
export const rowPitch = (tiles: FinishTiles) => tiles.width + tiles.joint;

export function stagger(a: number, b: number, pitch: number): number {
  const d = (((a - b) % pitch) + pitch) % pitch;
  return Math.min(d, pitch - d);
}

function rowOffsets(tiles: FinishTiles, next: () => number): number[] {
  const pitch = tilePitch(tiles);
  const offsets: number[] = [];
  const apartFrom = (offset: number, other: number | undefined) =>
    other === undefined || stagger(offset, other, pitch) >= LEAST_STAGGER;
  for (let row = 0; row < tiles.rows; row++) {
    const last = row === tiles.rows - 1;
    const apart = (offset: number) =>
      apartFrom(offset, offsets.at(-1)) && (!last || apartFrom(offset, offsets[0]));
    let offset = next() * pitch;
    for (let tried = 0; !apart(offset) && tried < TRIES; tried++) offset = next() * pitch;
    if (!apart(offset)) throw new Error('No row offset keeps the rows staggered');
    offsets.push(offset);
  }
  return offsets;
}

export function tileLayout(tiles: FinishTiles, seed: string): TileLayout {
  const next = randomFrom(seed);
  const pitch = tilePitch(tiles);
  const width = pitch * tiles.perRow;
  const offsets = rowOffsets(tiles, next);
  const placed = offsets.flatMap((offset, row) =>
    Array.from({ length: tiles.perRow }, (_, k) => ({
      x: offset + k * pitch,
      y: row * rowPitch(tiles),
      from: [
        next() * (tiles.sourceMetres - tiles.width),
        next() * (tiles.sourceMetres - tiles.length),
      ] as const,
    })),
  );
  return { width, height: rowPitch(tiles) * tiles.rows, tiles: placed };
}

const near = (a: number | undefined, b: number) => a !== undefined && Math.abs(a - b) < 1e-6;
const isCount = (n: number) => Number.isInteger(n) && n >= 1;

export function tilesProblem(
  tiles: FinishTiles,
  finish: Pick<Finish, 'tileSize' | 'tileHeight'>,
): string | undefined {
  const { sourceMetres, length, width, joint, perRow, rows, jointColor } = tiles;
  if (!(width > 0 && width <= length && length <= sourceMetres))
    return 'a tile is no wider than long and fits the source';
  if (!(joint > 0 && joint <= 0.01)) return 'a joint is more than 0 and at most 1 cm';
  if (!isCount(perRow) || !isCount(rows)) return 'the tiles per row and the rows are counts';
  if (tilePitch(tiles) < 2 * LEAST_STAGGER) return 'a tile is long enough to stagger the rows';
  if (!/^#[0-9a-f]{6}$/.test(jointColor)) return 'the joint colour is #rrggbb';
  if (!near(finish.tileSize, perRow * tilePitch(tiles)))
    return 'the tile size is the tiles and joints of one row';
  if (!near(finish.tileHeight, rows * rowPitch(tiles)))
    return 'the tile height is the rows and their joints';
  return undefined;
}
