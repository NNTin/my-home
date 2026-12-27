import { chunkLoaded, type ChunkLoadedInWorker } from '../published/states';

export interface ToThumbnailWorker {
  id: number;
  typeId: string;
}

export type FromThumbnailWorker =
  { id: number; blob: Blob } | { id: number; error: string } | ChunkLoadedInWorker;

export type Render = (typeId: string) => Promise<Blob>;

export interface RenderWorker {
  postMessage(message: ToThumbnailWorker): void;
  onmessage: ((event: MessageEvent<FromThumbnailWorker>) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
  terminate(): void;
}

interface Waiting {
  resolve(blob: Blob): void;
  reject(error: Error): void;
}

export const workersRender = () =>
  typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined';

export type RenderedBy = 'worker' | 'page';

export interface WorkerRender extends Render {
  warm(): void;
}

export function workerRender(
  start: () => RenderWorker,
  onPage: Render,
  rendered: (by: RenderedBy) => void = () => {},
): WorkerRender {
  const waiting = new Map<number, Waiting>();
  let worker: RenderWorker | undefined;
  let gone = false;
  let last = 0;

  const stop = (reason: string) => {
    gone = true;
    worker?.terminate();
    worker = undefined;
    for (const { reject } of waiting.values()) reject(new Error(reason));
    waiting.clear();
  };

  const started = (): RenderWorker => {
    if (worker) return worker;
    const made = start();
    made.onmessage = ({ data }) => {
      if ('chunkLoaded' in data) return chunkLoaded(data.chunkLoaded);
      const asked = waiting.get(data.id);
      if (!asked) return;
      waiting.delete(data.id);
      if ('blob' in data) asked.resolve(data.blob);
      else asked.reject(new Error(data.error));
    };
    made.onerror = (event) => stop(event.message || 'the thumbnail worker stopped');
    worker = made;
    return made;
  };

  const asked = (typeId: string) =>
    new Promise<Blob>((resolve, reject) => {
      const id = ++last;
      waiting.set(id, { resolve, reject });
      try {
        started().postMessage({ id, typeId });
      } catch (error) {
        waiting.delete(id);
        stop(error instanceof Error ? error.message : String(error));
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });

  const page = (typeId: string) => {
    rendered('page');
    return onPage(typeId);
  };

  const render: Render = async (typeId) => {
    if (gone) return page(typeId);
    let blob: Blob;
    try {
      blob = await asked(typeId);
    } catch {
      return page(typeId);
    }
    rendered('worker');
    return blob;
  };

  const warm = () => {
    if (gone) return;
    try {
      started();
    } catch (error) {
      stop(error instanceof Error ? error.message : String(error));
    }
  };

  return Object.assign(render, { warm });
}
