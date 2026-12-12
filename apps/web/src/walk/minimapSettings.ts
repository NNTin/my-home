import { MINIMAP_VERSION, StoredMinimap, type MinimapSettings } from '@my-home/shared';
import { readStored, storedValue, writeStored } from '../storage/stored';

export { MINIMAP_VERSION, type MinimapSettings };

export const MINIMAP_KEY = 'my-home.walk.minimap';

export const DEFAULT_MINIMAP: MinimapSettings = { orientation: 'heading', photos: false };

export const readMinimapSettings = (): MinimapSettings =>
  storedValue(readStored(MINIMAP_KEY, StoredMinimap))?.value ?? DEFAULT_MINIMAP;

export const writeMinimapSettings = (value: MinimapSettings) =>
  writeStored(MINIMAP_KEY, StoredMinimap, { v: MINIMAP_VERSION, value });
