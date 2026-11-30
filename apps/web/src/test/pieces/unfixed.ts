import type { Property } from './properties';

export const UNFIXED: Readonly<Record<string, readonly Property[]>> = {
  'window.casement': ['inside'],
  'window.tilt-turn': ['inside'],
  'door.interior': ['attached'],
  'door.exterior': ['inside', 'attached'],
  'furniture.chair': ['dimensions'],
  'kitchen.base-cabinet': ['inside', 'attached'],
  'kitchen.wall-shelf': ['dimensions'],
  'bath.shower': ['attached'],
  'bath.toilet': ['dimensions'],
  'fixture.radiator': ['attached', 'dimensions'],
  'garden.pergola': ['dimensions'],
  'garden.chair': ['inside', 'dimensions'],
  'garden.bench': ['inside', 'dimensions'],
  'garden.shrub': ['inside'],
  'garden.grass': ['inside', 'dimensions'],
  'garden.rock-pile': ['inside', 'attached', 'slits', 'dimensions'],
  'garden.bird-house': ['inside', 'dimensions'],
  'garden.bin': ['inside', 'dimensions'],
};
