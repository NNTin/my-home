import { createScope } from '../scope/scope';
import {
  customTextureKey,
  isArtworkTexture,
  deviceTextureFiles,
  finishes,
  TEXTURE_SIZES,
  type CustomTexture,
  type DeviceClass,
  type TextureFile,
  type TextureMap,
} from '@my-home/shared';
import {
  ClampToEdgeWrapping,
  NoColorSpace,
  RepeatWrapping,
  SRGBColorSpace,
  type Texture,
} from 'three';
import {
  loadCustomFromNetwork,
  loadFromNetwork,
  onStoreTextures,
  storeServes,
  type LoadCustomTexture,
  type LoadTexture,
  type StoreServes,
} from './load';
import { transientTextureError } from './textureErrors';
import { artworkUrl, offersTexture, textureUrl } from './urls';

export type { LoadCustomTexture, LoadTexture };

export const TEXTURE_TIMEOUT_MS = 30_000;
export const TEXTURE_RETRY_MS: readonly number[] = [1000, 3000];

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

export interface TexturePacer {
  waiting(): void;
  upload(texture: Texture): void;
}

interface Arrival {
  texture?: Texture;
  handOver(): void;
}

type Repeat = readonly [across: number, up: number];

export const ANISOTROPY = { phone: 4, desktop: 8 } as const;

function fit(texture: Texture, custom: CustomTexture) {
  if (isArtworkTexture(custom)) {
    texture.wrapS = texture.wrapT = ClampToEdgeWrapping;
    texture.repeat.set(1, -1);
    texture.offset.set(0, 1);
    return;
  }
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.repeat.set(1 / custom.metres, -1 / custom.metres);
}

export class FinishTextures {
  private readonly requested = new Set<string>();
  private readonly loaded = new Map<string, Partial<Record<TextureMap, Texture>>>();
  private readonly files = new Map<string, Promise<Texture>>();
  private readonly customs = new Map<string, Texture | undefined>();
  private readonly unserved = new Map<string, CustomTexture>();
  private offServed: (() => void) | undefined;
  private onList = 0;
  private readonly listeners = new Set<(event: TextureEvent) => void>();
  private readonly arrivals: Arrival[] = [];
  private pacer: TexturePacer | undefined;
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
    private readonly offers: (path: string) => boolean = offersTexture,
    private readonly retryMs: readonly number[] = TEXTURE_RETRY_MS,
    private readonly artworkUrlOf: (file: string) => string | undefined = artworkUrl,
    private readonly served: StoreServes = storeServes,
    private readonly onServed: (listener: () => void) => () => void = onStoreTextures,
  ) {}

  private loadOf(custom: CustomTexture): Promise<Texture | undefined> {
    const size = TEXTURE_SIZES[this.device];
    if (!isArtworkTexture(custom)) return this.loadCustom(custom.imageId, size);
    const url = this.artworkUrlOf(`${custom.artwork}-${size}.webp`);
    return url ? this.load(url) : Promise.resolve(undefined);
  }

  requestCustom(custom: CustomTexture): void {
    const key = customTextureKey(custom);
    if (this.customs.has(key)) return;
    this.customs.set(key, undefined);
    if (isArtworkTexture(custom)) return this.startCustom(key, custom);
    const served = this.served(custom.imageId);
    if (typeof served !== 'boolean') return void this.whenServed(served, key, custom);
    if (served) this.startCustom(key, custom);
    else this.notServed(key, custom);
  }

  private async whenServed(served: Promise<boolean>, key: string, custom: CustomTexture) {
    this.onList += 1;
    const known = await served;
    this.onList -= 1;
    if (this.disposed) return;
    if (known) return this.startCustom(key, custom);
    this.notServed(key, custom);
    for (const listener of [...this.listeners]) listener({ custom: key, unavailable: true });
  }

  private notServed(key: string, custom: CustomTexture) {
    this.customs.delete(key);
    this.unserved.set(key, custom);
    this.offServed ??= this.onServed(() => {
      const again = [...this.unserved.values()];
      this.unserved.clear();
      for (const next of again) this.requestCustom(next);
    });
  }

  private startCustom(key: string, custom: CustomTexture) {
    this.inFlight += 1;
    void this.arriveCustom(key, custom);
  }

  private async arriveCustom(key: string, custom: CustomTexture) {
    let texture: Texture | undefined;
    try {
      texture = await this.retried(() => this.inTime(this.loadOf(custom), key));
    } catch {
      return this.arrived({ handOver: () => this.settle(0, 1, { custom: key }) });
    }
    if (!texture) {
      return this.arrived({
        handOver: () => this.settle(0, 0, { custom: key, unavailable: true }),
      });
    }
    if (this.disposed) return texture.dispose();
    fit(texture, custom);
    texture.colorSpace = SRGBColorSpace;
    texture.anisotropy = ANISOTROPY[this.device];
    const made = texture;
    this.arrived({
      texture: made,
      handOver: () => {
        this.customs.set(key, made);
        this.settle(1, 0, { custom: key, texture: made });
      },
    });
  }

  custom(custom: CustomTexture): Texture | undefined {
    return this.customs.get(customTextureKey(custom));
  }

  request(finishId: string): void {
    if (this.requested.has(finishId)) return;
    this.requested.add(finishId);
    const finish = finishes.get(finishId);
    if (!finish?.tileSize) return;
    const repeat: Repeat = [1 / finish.tileSize, 1 / (finish.tileHeight ?? finish.tileSize)];
    for (const file of deviceTextureFiles(finish, this.device)) {
      if (!this.offers(file.path)) continue;
      this.inFlight += 1;
      void this.arrive(finishId, file, repeat);
    }
  }

  private async arrive(finishId: string, file: TextureFile, [across, up]: Repeat) {
    const shared = this.files.get(file.path);
    const loading = shared ?? this.fetch(file);
    if (!shared) this.files.set(file.path, loading);
    const own = shared ? 0 : 1;
    let texture: Texture;
    try {
      texture = await loading;
    } catch {
      return this.arrived({
        handOver: () => this.settle(0, own, { finish: finishId, map: file.map }),
      });
    }
    if (this.disposed) return shared ? undefined : texture.dispose();
    if (shared) {
      texture = texture.clone();
      texture.needsUpdate = true;
    }
    texture.wrapS = texture.wrapT = RepeatWrapping;
    texture.repeat.set(across, -up);
    texture.colorSpace = file.map === 'color' ? SRGBColorSpace : NoColorSpace;
    texture.anisotropy = ANISOTROPY[this.device];
    const made = texture;
    this.arrived({
      texture: made,
      handOver: () => {
        this.loaded.set(finishId, { ...this.loaded.get(finishId), [file.map]: made });
        this.settle(own, 0, { finish: finishId, map: file.map, texture: made });
      },
    });
  }

  pace(pacer: TexturePacer): () => void {
    this.pacer = pacer;
    if (this.arrivals.length > 0) pacer.waiting();
    return () => {
      if (this.pacer !== pacer) return;
      this.pacer = undefined;
      for (const arrival of this.arrivals.splice(0)) arrival.handOver();
    };
  }

  handOverNext(): boolean {
    let uploaded = false;
    for (let next = this.arrivals[0]; next; next = this.arrivals[0]) {
      if (next.texture) {
        if (uploaded) break;
        uploaded = true;
        this.pacer?.upload(next.texture);
      }
      this.arrivals.shift();
      next.handOver();
    }
    return this.arrivals.length > 0;
  }

  private arrived(arrival: Arrival) {
    if (!this.pacer) return arrival.handOver();
    this.arrivals.push(arrival);
    this.pacer.waiting();
  }

  private fetch(file: TextureFile): Promise<Texture> {
    const url = this.urlOf(file.path);
    if (!url) return Promise.reject(new Error(`No texture file ${file.path}`));
    return this.retried(() => this.inTime(this.load(url), file.path));
  }

  private async retried<T>(attempt: () => Promise<T>): Promise<T> {
    for (let tried = 0; ; tried++) {
      try {
        return await attempt();
      } catch (error) {
        const delay = this.retryMs[tried];
        if (delay === undefined || !transientTextureError(error)) throw error;
        const wait = createScope();
        try {
          await wait.sleep(delay);
        } finally {
          wait.end();
        }
      }
    }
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

  complete(finishId: string): boolean {
    const finish = finishes.get(finishId);
    if (!finish?.tileSize) return true;
    const maps = this.maps(finishId);
    return deviceTextureFiles(finish, this.device).every(
      (file) => !this.offers(file.path) || maps[file.map] !== undefined,
    );
  }

  subscribe(listener: (event: TextureEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  get pending(): number {
    return this.inFlight;
  }

  get unsettled(): number {
    return this.inFlight + this.onList;
  }

  dispose() {
    this.disposed = true;
    this.offServed?.();
    this.unserved.clear();
    this.listeners.clear();
    for (const { texture } of this.arrivals.splice(0)) texture?.dispose();
    for (const maps of this.loaded.values()) {
      for (const texture of Object.values(maps)) texture.dispose();
    }
    this.loaded.clear();
    this.files.clear();
    for (const texture of this.customs.values()) texture?.dispose();
    this.customs.clear();
  }

  counts() {
    return { loaded: this.done, failed: this.failures, pending: this.inFlight };
  }
}
