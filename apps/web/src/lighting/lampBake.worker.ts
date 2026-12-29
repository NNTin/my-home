import type { FromBakeWorker, ToBakeWorker } from './bakeWorker';
import { bakeBox } from './lampBake';

self.onmessage = ({ data }: MessageEvent<ToBakeWorker>) => {
  try {
    const bake = bakeBox(data.box, data.lamps);
    const transfer = [bake.volume.buffer, bake.floor.buffer, bake.ceiling.buffer];
    self.postMessage({ id: data.id, bake } satisfies FromBakeWorker, { transfer });
  } catch {
    self.postMessage({ id: data.id } satisfies FromBakeWorker);
  }
};
