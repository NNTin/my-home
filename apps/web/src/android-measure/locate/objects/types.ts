import type urls from 'virtual:object-models';

export type Box = [x: number, y: number, width: number, height: number];

export interface Found {
  name: string;
  score: number;
  box: Box;
}

export interface Pixels {
  width: number;
  height: number;
  data: ArrayBuffer;
}

export interface ObjectsLine {
  kind: 'objects';
  ageMs: number;
  found: Found[];
}

export type ModelName = 'detector' | 'segmenter' | 'embedder' | 'edgetam';

export interface Loaded {
  name: ModelName;
  ms: number | null;
  how: string;
  error: string | null;
}

export type ObjectUrls = typeof urls;

export type ToWorker =
  | { type: 'load'; urls: ObjectUrls }
  | { type: 'detect'; id: number; image: Pixels }
  | { type: 'mask'; id: number; image: Pixels; box: Box }
  | { type: 'edgetam'; id: number; image: Pixels; box: Box }
  | { type: 'memory' };

export interface Masked {
  maskMs: number | null;
  coverage: number | null;
  embedMs: number | null;
  dimensions: number | null;
  error: string | null;
}

export interface Segmented {
  prepMs: number | null;
  encoderMs: number | null;
  decoderMs: number | null;
  coverage: number | null;
  error: string | null;
}

export type FromWorker =
  | { type: 'loaded'; models: Loaded[]; heapMb: number | null; fetchedMb: number }
  | { type: 'detected'; id: number; ms: number; found: Found[] }
  | ({ type: 'masked'; id: number } & Masked)
  | ({ type: 'segmented'; id: number } & Segmented)
  | { type: 'memory'; heapMb: number | null }
  | { type: 'failed'; id: number; step: string; error: string };

export const message = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

export function heapMb(): number | null {
  const memory = (performance as { memory?: { usedJSHeapSize?: number } }).memory;
  return memory?.usedJSHeapSize ? Math.round(memory.usedJSHeapSize / 1e5) / 10 : null;
}
