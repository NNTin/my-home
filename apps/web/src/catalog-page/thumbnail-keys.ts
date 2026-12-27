import { catalog } from '@my-home/shared';
import type { Part } from '../catalog/types';
import { thumbnailParts } from './preview';
import { orNothing, type ThumbnailStore } from './thumbnail-cache';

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

export function typeThumbnailParts(typeId: string): Part[] {
  const type = catalog.get(typeId);
  if (!type) throw new Error(`The catalogue has no type ${typeId}`);
  return thumbnailParts(type);
}

export interface Thumbnails {
  get(typeId: string): Promise<Blob>;
}

export function createThumbnails({
  store,
  partsOf,
  render,
}: {
  store: ThumbnailStore;
  partsOf(typeId: string): Promise<readonly Part[]>;
  render(parts: readonly Part[]): Promise<Blob>;
}): Thumbnails {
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
  return {
    async get(typeId) {
      const parts = await partsOf(typeId);
      const key = thumbnailKey(typeId, parts);
      const cached = await orNothing(store.get(key));
      if (cached) return cached;
      const blob = await rendered(parts);
      await orNothing(store.put(key, blob));
      return blob;
    },
  };
}
