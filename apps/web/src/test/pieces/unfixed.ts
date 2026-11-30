import type { Property } from './properties';

export const UNFIXED: Readonly<Record<string, readonly Property[]>> = {
  'window.casement': ['inside'],
  'window.tilt-turn': ['inside'],
  'furniture.chair': ['dimensions'],
  'kitchen.base-cabinet': ['inside'],
  'kitchen.wall-shelf': ['dimensions'],
  'bath.toilet': ['dimensions'],
  'fixture.radiator': ['dimensions'],
  'garden.pergola': ['dimensions'],
  'garden.chair': ['inside', 'dimensions'],
  'garden.bench': ['inside', 'dimensions'],
  'garden.shrub': ['inside'],
  'garden.grass': ['inside', 'dimensions'],
  'garden.rock-pile': ['inside', 'dimensions'],
  'garden.bird-house': ['inside', 'dimensions'],
  'garden.bin': ['inside', 'dimensions'],
};
