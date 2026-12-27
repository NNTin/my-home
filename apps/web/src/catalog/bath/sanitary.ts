import type { PartMaterial, PartUv } from '../types';

export const CERAMIC: PartMaterial = { finish: 'ceramic.white' };
export const WHITE = '#ffffff';
export const WALL_TILE: PartMaterial = { finish: 'tile.light-20x50' };
export const LARGE_TILE: PartMaterial = { finish: 'tile.light-60' };

export const fromTheFloor = (origin: PartUv['origin'], u: PartUv['u']): PartUv => ({
  origin,
  u,
  v: [0, 1, 0],
});
