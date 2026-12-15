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

export interface Loaded {
  ms: number | null;
  how: string;
  error: string | null;
}

export type ToWorker =
  | {
      type: 'load';
      loader: string;
      binary: string;
      model: string;
      delegate: 'CPU' | 'GPU';
    }
  | { type: 'detect'; id: number; image: Pixels };

export type FromWorker =
  | ({ type: 'loaded' } & Loaded)
  | { type: 'detected'; id: number; ms: number; found: Found[] }
  | { type: 'failed'; id: number; error: string };

export interface ToEncoder {
  id: number;
  image: Pixels;
  quality: number;
}

export type FromEncoder =
  | { type: 'encoded'; id: number; ms: number; jpeg: string }
  | { type: 'failed'; id: number; error: string };

export const message = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

export function heapMb(): number | null {
  const memory = (performance as { memory?: { usedJSHeapSize?: number } }).memory;
  return memory?.usedJSHeapSize ? Math.round(memory.usedJSHeapSize / 1e5) / 10 : null;
}
