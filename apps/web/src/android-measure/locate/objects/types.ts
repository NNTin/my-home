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

export interface PlacedAt {
  x: number;
  z: number;
  how: 'depth' | 'floor';
  raised: boolean;
}

export interface ObjectsLine {
  kind: 'objects';
  ageMs: number;
  found: (Found & { at?: PlacedAt })[];
}

export type ToWorker =
  | { type: 'load'; loader: string; binary: string; model: string }
  | { type: 'detect'; id: number; image: Pixels };

export type FromWorker =
  | { type: 'loaded'; ms: number }
  | { type: 'unavailable'; error: string }
  | { type: 'detected'; id: number; ms: number; found: Found[] }
  | { type: 'failed'; id: number; error: string };

export const message = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);
