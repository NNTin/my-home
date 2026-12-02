import { createScope } from '../scope/scope';
import {
  customTextureKey,
  deviceTextureFiles,
  finishes,
  TEXTURE_SIZES,
  type CustomTexture,
  type DeviceClass,
  type TextureFile,
  type TextureMap,
} from '@my-home/shared';
import { generatedImagesApi } from '../api';
import { fetchBehindSignOn } from '../api/session';
import { NoColorSpace, RepeatWrapping, SRGBColorSpace, Texture } from 'three';
import { textureUrl } from './urls';

export type LoadTexture = (url: string) => Promise<Texture>;

export const TEXTURE_TIMEOUT_MS = 30_000;

const loadFromNetwork: LoadTexture = async (url) => {
  if (import.meta.env.MODE === 'test') {
    throw new Error(`A test must not load a texture (${url})`);
  }
  const response = await fetchBehindSignOn(url);
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  const bitmap = await createImageBitmap(await response.blob(), { colorSpaceConversion: 'none' });
  const texture = new Texture(bitmap);
  texture.flipY = false;
  texture.needsUpdate = true;
  return texture;
};

export type LoadCustomTexture = (imageId: string, size: number) => Promise<Texture | undefined>;

const loadCustomFromNetwork: LoadCustomTexture = async (imageId, size) => {
  if (import.meta.env.MODE === 'test') {
    throw new Error(`A test must not load a texture (${imageId})`);
  }
  const url = generatedImagesApi.textureUrl(imageId);
  const response = await fetchBehindSignOn(url);
  if (response.status === 404) return undefined;
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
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

export interface FinishTextureEvent {
  finish: string;
  map: TextureMap;
  texture?: Texture;
}

export interface CustomTextureEvent {
  custom: string;
  texture?: Texture;
  unavailable?: true;
}

export type TextureEvent = FinishTextureEvent | CustomTextureEvent;

export const textureFailed = (event: TextureEvent) =>
  !event.texture && !('custom' in event && event.unavailable);

export class FinishTextures {
  private readonly requested = new Set<string>();
  private readonly loaded = new Map<string, Partial<Record<TextureMap, Texture>>>();
  private readonly customs = new Map<string, Texture | undefined>();
  private readonly listeners = new Set<(event: TextureEvent) => void>();
  private inFlight = 0;
  private done = 0;
  private failures = 0;
  private disposed = false;

  constructor(
    readonly device: DeviceClass,
    private readonly load: LoadTexture = loadFromNetwork,
    private readonly urlOf: (path: string) => string | undefined = textureUrl,
    private readonly timeoutMs = TEXTURE_TIMEOUT_MS,
    private readonly loadCustom: LoadCustomTexture = loadCustomFromNetwork,
  ) {}

  requestCustom(custom: CustomTexture): void {
    const key = customTextureKey(custom);
    if (this.customs.has(key)) return;
    this.customs.set(key, undefined);
    this.inFlight += 1;
    void this.arriveCustom(key, custom);
  }

  private async arriveCustom(key: string, custom: CustomTexture) {
    let texture: Texture | undefined;
    try {
      texture = await this.inTime(
        this.loadCustom(custom.imageId, TEXTURE_SIZES[this.device]),
        custom.imageId,
      );
    } catch {
      return this.settle(0, 1, { custom: key });
    }
    if (!texture) return this.settle(0, 0, { custom: key, unavailable: true });
    if (this.disposed) return texture.dispose();
    texture.wrapS = texture.wrapT = RepeatWrapping;
    texture.repeat.set(1 / custom.metres, -1 / custom.metres);
    texture.colorSpace = SRGBColorSpace;
    texture.anisotropy = 4;
    this.customs.set(key, texture);
    this.settle(1, 0, { custom: key, texture });
  }

  custom(custom: CustomTexture): Texture | undefined {
    return this.customs.get(customTextureKey(custom));
  }

  request(finishId: string): void {
    if (this.requested.has(finishId)) return;
    this.requested.add(finishId);
    const finish = finishes.get(finishId);
    if (!finish?.tileSize) return;
    const repeat = 1 / finish.tileSize;
    for (const file of deviceTextureFiles(finish, this.device)) {
      this.inFlight += 1;
      void this.arrive(finishId, file, repeat);
    }
  }

  private async arrive(finishId: string, file: TextureFile, repeat: number) {
    let texture: Texture;
    try {
      texture = await this.fetch(file);
    } catch {
      return this.settle(0, 1, { finish: finishId, map: file.map });
    }
    if (this.disposed) return texture.dispose();
    texture.wrapS = texture.wrapT = RepeatWrapping;
    texture.repeat.set(repeat, -repeat);
    texture.colorSpace = file.map === 'color' ? SRGBColorSpace : NoColorSpace;
    texture.anisotropy = 4;
    this.loaded.set(finishId, { ...this.loaded.get(finishId), [file.map]: texture });
    this.settle(1, 0, { finish: finishId, map: file.map, texture });
  }

  private fetch(file: TextureFile): Promise<Texture> {
    const url = this.urlOf(file.path);
    if (!url) return Promise.reject(new Error(`No texture file ${file.path}`));
    return this.inTime(this.load(url), file.path);
  }

  private async inTime<T>(loading: Promise<T>, what: string): Promise<T> {
    const wait = createScope();
    const tooLate = new Promise<never>((_, reject) => {
      wait.after(this.timeoutMs, () => reject(new Error(`${what} timed out`)));
    });
    try {
      return await Promise.race([loading, tooLate]);
    } catch (error) {
      throw error instanceof Error ? error : new Error(String(error));
    } finally {
      wait.end();
    }
  }

  private settle(done: number, failed: number, event: TextureEvent) {
    this.inFlight -= 1;
    this.done += done;
    this.failures += failed;
    for (const listener of [...this.listeners]) listener(event);
  }

  maps(finishId: string): Partial<Record<TextureMap, Texture>> {
    return this.loaded.get(finishId) ?? {};
  }

  subscribe(listener: (event: TextureEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  get pending(): number {
    return this.inFlight;
  }

  dispose() {
    this.disposed = true;
    this.listeners.clear();
    for (const maps of this.loaded.values()) {
      for (const texture of Object.values(maps)) texture.dispose();
    }
    this.loaded.clear();
    for (const texture of this.customs.values()) texture?.dispose();
    this.customs.clear();
  }

  counts() {
    return { loaded: this.done, failed: this.failures, pending: this.inFlight };
  }
}
