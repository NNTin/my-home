import { measuredRoughness } from './definitions/roughness';
import type { Finish, MeasuredRoughness, TextureMap } from './types';

export type DeviceClass = 'phone' | 'desktop';

export const TEXTURE_SIZES = { phone: 512, desktop: 1024 } as const;
export type TextureSize = (typeof TEXTURE_SIZES)[DeviceClass];

export interface TextureFile {
  set: string;
  map: TextureMap;
  size: TextureSize;
  path: string;
}

const file = (set: string, map: TextureMap, size: TextureSize): TextureFile => ({
  set,
  map,
  size,
  path: `${set}/${map}-${size}.webp`,
});

export const deviceHasMap = (device: DeviceClass, map: TextureMap) =>
  device === 'desktop' || map !== 'roughness';

export const LUMINANCE_WEIGHTS = [0.2126729, 0.7151522, 0.072175] as const;

export const measuredRoughnessOf = (finish: Finish): MeasuredRoughness | undefined =>
  finish.texture?.maps.includes('roughness') ? measuredRoughness[finish.texture.id] : undefined;

export function deviceTextureFiles(finish: Finish, device: DeviceClass): TextureFile[] {
  const { texture } = finish;
  if (!texture) return [];
  return texture.maps
    .filter((map) => deviceHasMap(device, map))
    .map((map) => file(texture.id, map, TEXTURE_SIZES[device]));
}

export const textureFiles = (finish: Finish): TextureFile[] => [
  ...deviceTextureFiles(finish, 'phone'),
  ...deviceTextureFiles(finish, 'desktop'),
];

const BYTES_PER_PIXEL = 4;
const MIPMAP_FACTOR = 1.33;
export const textureMemoryBytes = (size: number) => size * size * BYTES_PER_PIXEL * MIPMAP_FACTOR;

const MB = 1_000_000;

export const TEXTURE_BUDGETS = {
  download: { phone: 1.5 * MB, desktop: 6 * MB },
  memory: { phone: 40 * MB, desktop: 220 * MB },
  folder: 16 * MB,
} as const;
