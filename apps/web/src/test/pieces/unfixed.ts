import type { Property } from './properties';

export const UNFIXED: Readonly<Record<string, readonly Property[]>> = {
  'window.casement': ['inside'],
  'window.tilt-turn': ['inside'],
  'furniture.chair': ['dimensions'],
  'kitchen.base-cabinet': ['inside', 'attached', 'slits'],
  'kitchen.wall-shelf': ['dimensions'],
  'bath.shower': ['attached'],
  'bath.toilet': ['dimensions'],
  'fixture.radiator': ['attached', 'dimensions'],
  'garden.pergola': ['slits', 'dimensions'],
  'garden.chair': ['inside', 'dimensions'],
  'garden.bench': ['inside', 'dimensions'],
  'garden.shrub': ['inside'],
  'garden.grass': ['inside', 'dimensions'],
  'garden.rock-pile': ['inside', 'attached', 'slits', 'dimensions'],
  'garden.bird-house': ['inside', 'dimensions'],
  'garden.bin': ['inside', 'slits', 'dimensions'],
};
