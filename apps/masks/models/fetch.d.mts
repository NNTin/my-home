import type { Pinned } from './pinned.mjs';

export function fetchModels(
  folder: string,
  options?: { pinned?: Pinned[]; get?: (url: string) => Promise<Uint8Array> },
): Promise<string[]>;
