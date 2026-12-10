import { HandLandmarker } from '@mediapipe/tasks-vision';
import { model, wasmBinary, wasmLoader } from 'virtual:hand-landmarker';
import type { Delegate } from '../hands-report';
import type { ImagePoint } from './stats';

export interface WorldPoint {
  x: number;
  y: number;
  z: number;
}

export interface Hands {
  detect(image: ImageData, timestampMs: number): ImagePoint[] | null;
  world(): WorldPoint[] | null;
  close(): void;
}

export async function createHands(delegate: Delegate): Promise<Hands> {
  const landmarker = await HandLandmarker.createFromOptions(
    { wasmLoaderPath: wasmLoader, wasmBinaryPath: wasmBinary },
    {
      baseOptions: { modelAssetPath: model, delegate },
      runningMode: 'VIDEO',
      numHands: 1,
    },
  );
  let last = -Infinity;
  let metric: WorldPoint[] | null = null;
  return {
    detect(image, timestampMs) {
      const at = Math.max(Math.round(timestampMs), last + 1);
      last = at;
      const found = landmarker.detectForVideo(image, at);
      const hand = found.landmarks[0];
      metric = hand ? (found.worldLandmarks[0]?.map(({ x, y, z }) => ({ x, y, z })) ?? null) : null;
      return hand ? hand.map((point) => ({ x: point.x, y: point.y })) : null;
    },
    world: () => metric,
    close: () => landmarker.close(),
  };
}

const sizeOf = (url: string): number | null => {
  const entry = performance.getEntriesByName(new URL(url, window.location.href).href)[0] as
    PerformanceResourceTiming | undefined;
  return entry && entry.decodedBodySize > 0 ? entry.decodedBodySize : null;
};

export const loadedSizes = () => ({ modelBytes: sizeOf(model), wasmBytes: sizeOf(wasmBinary) });
