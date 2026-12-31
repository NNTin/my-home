import type { GeneratedImage } from '@my-home/shared';

export type StoreServes = (imageId: string) => boolean | Promise<boolean>;

let served: ReadonlySet<string> | undefined;
const waiting = new Set<() => void>();
const listeners = new Set<() => void>();

function serve(ids: ReadonlySet<string>) {
  served = ids;
  for (const wake of waiting) wake();
  waiting.clear();
  for (const listener of listeners) listener();
}

export function serveStoreTextures(
  images: readonly Pick<GeneratedImage, 'id' | 'kind' | 'deletedAt'>[],
) {
  serve(
    new Set(images.filter((i) => i.kind === 'texture' && i.deletedAt === null).map((i) => i.id)),
  );
}

export function storeTexturesFailed() {
  serve(new Set());
}

export function onStoreTextures(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const storeServes: StoreServes = (imageId) =>
  served
    ? served.has(imageId)
    : new Promise((resolve) => waiting.add(() => resolve(served?.has(imageId) ?? false)));

export function forgetStoreTextures() {
  served = undefined;
}
