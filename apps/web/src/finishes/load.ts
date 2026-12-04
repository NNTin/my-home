import { Texture } from 'three';
import { generatedImagesApi } from '../api';
import { fetchBehindSignOn } from '../api/session';

export type LoadTexture = (url: string) => Promise<Texture>;

export class TextureHttpError extends Error {
  constructor(
    readonly url: string,
    readonly status: number,
  ) {
    super(`${url}: HTTP ${status}`);
  }
}

export const transientTextureError = (error: unknown) =>
  error instanceof TypeError || (error instanceof TextureHttpError && error.status >= 500);

export const loadFromNetwork: LoadTexture = async (url) => {
  if (import.meta.env.MODE === 'test') {
    throw new Error(`A test must not load a texture (${url})`);
  }
  const response = await fetchBehindSignOn(url);
  if (!response.ok) throw new TextureHttpError(url, response.status);
  const bitmap = await createImageBitmap(await response.blob(), { colorSpaceConversion: 'none' });
  const texture = new Texture(bitmap);
  texture.flipY = false;
  texture.needsUpdate = true;
  return texture;
};

export type LoadCustomTexture = (imageId: string, size: number) => Promise<Texture | undefined>;

export const loadCustomFromNetwork: LoadCustomTexture = async (imageId, size) => {
  if (import.meta.env.MODE === 'test') {
    throw new Error(`A test must not load a texture (${imageId})`);
  }
  const url = generatedImagesApi.textureUrl(imageId);
  const response = await fetchBehindSignOn(url);
  if (response.status === 404) return undefined;
  if (!response.ok) throw new TextureHttpError(url, response.status);
  const full = await createImageBitmap(await response.blob(), { colorSpaceConversion: 'none' });
  const scale = size / Math.max(full.width, full.height);
  let bitmap = full;
  if (scale < 1) {
    bitmap = await createImageBitmap(full, {
      resizeWidth: Math.max(1, Math.round(full.width * scale)),
      resizeHeight: Math.max(1, Math.round(full.height * scale)),
      resizeQuality: 'high',
      colorSpaceConversion: 'none',
    });
    full.close();
  }
  const texture = new Texture(bitmap);
  texture.flipY = false;
  texture.needsUpdate = true;
  return texture;
};
