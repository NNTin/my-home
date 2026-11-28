import {
  deviceTextureFiles,
  finishes,
  type DeviceClass,
  type TextureFile,
  type TextureMap,
} from '@my-home/shared';
import { NoColorSpace, RepeatWrapping, SRGBColorSpace, Texture } from 'three';
import { textureUrl } from './urls';

export type LoadTexture = (url: string) => Promise<Texture>;

export const TEXTURE_TIMEOUT_MS = 30_000;

const loadFromNetwork: LoadTexture = (url) => {
  if (import.meta.env.MODE === 'test') {
    return Promise.reject(new Error(`A test must not load a texture (${url})`));
  }
  return fetch(url)
    .then((response) => {
      if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
      return response.blob();
    })
    .then((blob) => createImageBitmap(blob, { colorSpaceConversion: 'none' }))
    .then((bitmap) => {
      const texture = new Texture(bitmap);
      texture.flipY = false;
      texture.needsUpdate = true;
      return texture;
    });
};

export interface TextureEvent {
  finish: string;
  map: TextureMap;
  texture?: Texture;
}

export class FinishTextures {
  private readonly requested = new Set<string>();
  private readonly loaded = new Map<string, Partial<Record<TextureMap, Texture>>>();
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
  ) {}

  request(finishId: string): void {
    if (this.requested.has(finishId)) return;
    this.requested.add(finishId);
    const finish = finishes.get(finishId);
    if (!finish?.tileSize) return;
    const repeat = 1 / finish.tileSize;
    for (const file of deviceTextureFiles(finish, this.device)) {
      this.inFlight += 1;
      void this.fetch(file).then(
        (texture) => {
          if (this.disposed) return texture.dispose();
          texture.wrapS = texture.wrapT = RepeatWrapping;
          texture.repeat.set(repeat, -repeat);
          texture.colorSpace = file.map === 'color' ? SRGBColorSpace : NoColorSpace;
          texture.anisotropy = 4;
          this.loaded.set(finishId, { ...this.loaded.get(finishId), [file.map]: texture });
          this.settle(1, 0, { finish: finishId, map: file.map, texture });
        },
        () => this.settle(0, 1, { finish: finishId, map: file.map }),
      );
    }
  }

  private fetch(file: TextureFile): Promise<Texture> {
    const url = this.urlOf(file.path);
    if (!url) return Promise.reject(new Error(`No texture file ${file.path}`));
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`${file.path} timed out`)), this.timeoutMs);
      this.load(url).then(
        (texture) => {
          clearTimeout(timer);
          resolve(texture);
        },
        (error: unknown) => {
          clearTimeout(timer);
          reject(error instanceof Error ? error : new Error(String(error)));
        },
      );
    });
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
  }

  counts() {
    return { loaded: this.done, failed: this.failures, pending: this.inFlight };
  }
}
