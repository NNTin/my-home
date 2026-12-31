import { Texture } from 'three';
import type { LoadCustomTexture, LoadTexture, StoreServes } from '../finishes/load';

const files = import.meta.glob<string>(
  '../finishes/textures/{concrete-screed,tile-light-60,tile-oak-look}/color-512.webp',
  { eager: true, query: '?inline', import: 'default' },
);

export const inlinedFile = (path: string) => path.replace(/-\d+\.webp$/, '-512.webp');

export const textureUrl = (path: string): string | undefined =>
  files[`../finishes/textures/${inlinedFile(path)}`];

export const artworkUrl = (_file: string): string | undefined => undefined;

export const offersTexture = (path: string): boolean => textureUrl(path) !== undefined;

export function bytesOf(dataUrl: string): Uint8Array<ArrayBuffer> {
  const text = atob(dataUrl.slice(dataUrl.indexOf(',') + 1));
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
  return bytes;
}

export const loadFromNetwork: LoadTexture = async (dataUrl) => {
  const image = new Blob([bytesOf(dataUrl)], { type: 'image/webp' });
  const texture = new Texture(await createImageBitmap(image, { colorSpaceConversion: 'none' }));
  texture.flipY = false;
  texture.needsUpdate = true;
  return texture;
};

export const loadCustomFromNetwork: LoadCustomTexture = () => Promise.resolve(undefined);

export const storeServes: StoreServes = () => false;

export const onStoreTextures =
  (_listener: () => void): (() => void) =>
  () =>
    undefined;
