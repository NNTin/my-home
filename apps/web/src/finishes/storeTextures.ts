import type { GeneratedImage } from '@my-home/shared';

export type StoreServes = (imageId: string) => boolean | Promise<boolean>;

let served: ReadonlySet<string> | undefined;
const waiting = new Set<() => void>();

export function serveStoreTextures(
  images: readonly Pick<GeneratedImage, 'id' | 'kind' | 'deletedAt'>[],
) {
  served = new Set(
    images.filter((i) => i.kind === 'texture' && i.deletedAt === null).map((i) => i.id),
  );
  for (const wake of waiting) wake();
  waiting.clear();
}

export const storeServes: StoreServes = (imageId) =>
  served
    ? served.has(imageId)
    : new Promise((resolve) => waiting.add(() => resolve(served?.has(imageId) ?? false)));

export function forgetStoreTextures() {
  served = undefined;
  waiting.clear();
}
