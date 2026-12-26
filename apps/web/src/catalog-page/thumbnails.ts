import { catalog, type CatalogType } from '@my-home/shared';
import { useEffect, useState } from 'react';
import { inScope } from '../scope/scope';
import type { Part } from '../catalog/types';
import { thumbnailParts } from './preview';
import { publish } from '../published/states';
import { workerRender, workersRender, type Render, type RenderedBy } from './workerRender';

export const THUMBNAIL_CACHE = 'my-home-thumbnails';

export function hashParts(parts: readonly Part[]): string {
  const tilted = parts.some((p) => p.rotationX !== undefined);
  const text = JSON.stringify(tilted ? { renderer: 2, parts } : parts);
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

export const thumbnailKey = (typeId: string, parts: readonly Part[]) =>
  `thumb:${typeId}:${hashParts(parts)}`;

export interface ThumbnailStore {
  get(key: string): Promise<Blob | undefined>;
  put(key: string, blob: Blob): Promise<void>;
  prune?(typeIds: ReadonlySet<string>): Promise<void>;
}

const typeOfKey = (key: string) => key.split(':')[1];

export function cacheStorageStore(name = THUMBNAIL_CACHE): ThumbnailStore {
  const url = (key: string) =>
    new URL(`/__thumbnails/${encodeURIComponent(key)}`, window.location.origin).href;
  let ofType: Promise<Map<string, Request[]>> | undefined;
  const listed = async (cache: Cache) => {
    const prefix = url('');
    const kept = new Map<string, Request[]>();
    for (const request of await cache.keys()) {
      if (!request.url.startsWith(prefix)) continue;
      const typeId = typeOfKey(decodeURIComponent(request.url.slice(prefix.length))) ?? '';
      kept.set(typeId, [...(kept.get(typeId) ?? []), request]);
    }
    return kept;
  };
  return {
    async get(key) {
      const response = await (await caches.open(name)).match(url(key));
      return response ? response.blob() : undefined;
    },
    async put(key, blob) {
      const cache = await caches.open(name);
      await cache.put(url(key), new Response(blob, { headers: { 'content-type': blob.type } }));
      const kept = await (ofType ??= listed(cache));
      const typeId = typeOfKey(key) ?? '';
      for (const older of kept.get(typeId) ?? []) {
        if (older.url !== url(key)) await cache.delete(older);
      }
      kept.set(typeId, [new Request(url(key))]);
    },
    async prune(typeIds) {
      const cache = await caches.open(name);
      const kept = await (ofType = listed(cache));
      for (const [typeId, requests] of kept) {
        if (typeId && typeIds.has(typeId)) continue;
        for (const stale of requests) await cache.delete(stale);
        kept.delete(typeId);
      }
    },
  };
}

export function memoryStore(): ThumbnailStore {
  const blobs = new Map<string, Blob>();
  return {
    get: (key) => Promise.resolve(blobs.get(key)),
    put: (key, blob) => {
      blobs.set(key, blob);
      return Promise.resolve();
    },
  };
}

export interface Thumbnailer {
  get(typeId: string, parts: readonly Part[]): Promise<string>;
}

async function orNothing<T>(work: Promise<T> | undefined): Promise<T | undefined> {
  try {
    return await work;
  } catch {
    return undefined;
  }
}

export function createThumbnailer({
  store,
  render,
  toUrl = (blob) => URL.createObjectURL(blob),
}: {
  store: ThumbnailStore;
  render(parts: readonly Part[]): Promise<Blob>;
  toUrl?(blob: Blob): string;
}): Thumbnailer {
  const urls = new Map<string, Promise<string>>();
  let queue: Promise<unknown> = Promise.resolve();
  const inTurn = async (before: Promise<unknown>, parts: readonly Part[]) => {
    await before;
    return render(parts);
  };
  const rendered = (parts: readonly Part[]) => {
    const next = inTurn(queue, parts);
    queue = orNothing(next);
    return next;
  };
  const load = async (key: string, parts: readonly Part[]) => {
    const cached = await orNothing(store.get(key));
    if (cached) return toUrl(cached);
    const blob = await rendered(parts);
    await orNothing(store.put(key, blob));
    return toUrl(blob);
  };
  return {
    get(typeId, parts) {
      const key = thumbnailKey(typeId, parts);
      let url = urls.get(key);
      if (!url) {
        url = load(key, parts);
        urls.set(key, url);
      }
      return url;
    },
  };
}

const renderedOnPage: Render = async (parts) =>
  (await import('./thumbnail-on-page')).renderThumbnail(parts);

let shared: Thumbnailer | undefined;
const thumbnailer = () => {
  if (shared) return shared;
  const store = typeof caches === 'undefined' ? memoryStore() : cacheStorageStore();
  void orNothing(store.prune?.(new Set(catalog.types.map((t) => t.id))));
  let onPage = false;
  const rendered = (by: RenderedBy) => {
    onPage ||= by === 'page';
    publish('thumbnails', onPage ? 'page' : 'worker');
  };
  const render = workerRender(
    () => {
      if (!workersRender()) throw new Error('this browser renders no thumbnail in a worker');
      return new Worker(new URL('./thumbnail-worker.ts', import.meta.url), { type: 'module' });
    },
    renderedOnPage,
    rendered,
  );
  return (shared = createThumbnailer({ store, render }));
};

export function useThumbnail(type: CatalogType, element: Element | null): string | undefined {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!element) return;
    return inScope((scope) => {
      const start = async () => {
        const made = await orNothing(thumbnailer().get(type.id, thumbnailParts(type)));
        if (made !== undefined && !scope.ended) setUrl(made);
      };
      if (typeof IntersectionObserver === 'undefined') return void start();
      const observer = new IntersectionObserver(
        (entries) => {
          if (!entries.some((e) => e.isIntersecting)) return;
          observer.disconnect();
          void start();
        },
        { rootMargin: '200px' },
      );
      observer.observe(element);
      scope.onEnd(() => observer.disconnect());
    });
  }, [type, element]);
  return url;
}
