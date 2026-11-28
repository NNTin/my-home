import { catalog, type CatalogType } from '@my-home/shared';
import { useEffect, useState } from 'react';
import type { Part } from '../catalog/types';
import { thumbnailParts } from './preview';
import { renderThumbnail } from './renderThumbnail';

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
  return {
    async get(key) {
      const response = await (await caches.open(name)).match(url(key));
      return response ? response.blob() : undefined;
    },
    async put(key, blob) {
      const cache = await caches.open(name);
      await cache.put(url(key), new Response(blob, { headers: { 'content-type': blob.type } }));
      const typePrefix = url(key.slice(0, key.lastIndexOf(':') + 1));
      for (const request of await cache.keys()) {
        if (request.url.startsWith(typePrefix) && request.url !== url(key))
          await cache.delete(request);
      }
    },
    async prune(typeIds) {
      const cache = await caches.open(name);
      const prefix = url('');
      for (const request of await cache.keys()) {
        if (!request.url.startsWith(prefix)) continue;
        const typeId = typeOfKey(decodeURIComponent(request.url.slice(prefix.length)));
        if (!typeId || !typeIds.has(typeId)) await cache.delete(request);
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
  const rendered = (parts: readonly Part[]) => {
    const next = queue.then(() => render(parts));
    queue = next.catch(() => undefined);
    return next;
  };
  const load = async (key: string, parts: readonly Part[]) => {
    const cached = await store.get(key).catch(() => undefined);
    if (cached) return toUrl(cached);
    const blob = await rendered(parts);
    await store.put(key, blob).catch(() => undefined);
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

let shared: Thumbnailer | undefined;
const thumbnailer = () => {
  if (shared) return shared;
  const store = typeof caches === 'undefined' ? memoryStore() : cacheStorageStore();
  void store.prune?.(new Set(catalog.types.map((t) => t.id))).catch(() => undefined);
  return (shared = createThumbnailer({ store, render: renderThumbnail }));
};

export function useThumbnail(type: CatalogType, element: Element | null): string | undefined {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!element) return;
    let live = true;
    const start = () =>
      thumbnailer()
        .get(type.id, thumbnailParts(type))
        .then((u) => live && setUrl(u))
        .catch(() => undefined);
    if (typeof IntersectionObserver === 'undefined') {
      void start();
      return () => void (live = false);
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        observer.disconnect();
        void start();
      },
      { rootMargin: '200px' },
    );
    observer.observe(element);
    return () => {
      live = false;
      observer.disconnect();
    };
  }, [type, element]);
  return url;
}
