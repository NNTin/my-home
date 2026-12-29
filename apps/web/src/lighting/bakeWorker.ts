import { bakeHere, type Baker } from './bakedLamps';
import type { BakeBox, BakeLamp, BoxBake } from './lampBake';

export interface ToBakeWorker {
  id: number;
  box: BakeBox;
  lamps: readonly BakeLamp[];
}

export interface FromBakeWorker {
  id: number;
  bake?: BoxBake;
}

export interface BakeClient {
  baker: Baker;
  close(): void;
}

export function bakeClient(): BakeClient {
  if (typeof Worker === 'undefined') return { baker: bakeHere, close: () => {} };
  const worker = new Worker(new URL('./lampBake.worker.ts', import.meta.url), { type: 'module' });
  const asked = new Map<number, (bake: BoxBake | undefined) => void>();
  let next = 0;
  worker.onmessage = ({ data }: MessageEvent<FromBakeWorker>) => {
    asked.get(data.id)?.(data.bake);
    asked.delete(data.id);
  };
  worker.onerror = () => {
    for (const settle of asked.values()) settle(undefined);
    asked.clear();
  };
  const baker: Baker = async (box, lamps) => {
    const bake = await new Promise<BoxBake | undefined>((resolve) => {
      const id = next++;
      asked.set(id, resolve);
      worker.postMessage({ id, box, lamps } satisfies ToBakeWorker);
    });
    return bake ?? bakeHere(box, lamps);
  };
  return { baker, close: () => worker.terminate() };
}
