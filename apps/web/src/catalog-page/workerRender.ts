import type { Part } from '../catalog/types';

export interface ToThumbnailWorker {
  id: number;
  parts: readonly Part[];
}

export type FromThumbnailWorker = { id: number; blob: Blob } | { id: number; error: string };

export type Render = (parts: readonly Part[]) => Promise<Blob>;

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

export function workerRender(
  start: () => RenderWorker,
  onPage: Render,
  rendered: (by: RenderedBy) => void = () => {},
): Render {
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

  const asked = (parts: readonly Part[]) =>
    new Promise<Blob>((resolve, reject) => {
      const id = ++last;
      waiting.set(id, { resolve, reject });
      try {
        started().postMessage({ id, parts });
      } catch (error) {
        waiting.delete(id);
        stop(error instanceof Error ? error.message : String(error));
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });

  const page = (parts: readonly Part[]) => {
    rendered('page');
    return onPage(parts);
  };

  return async (parts) => {
    if (gone) return page(parts);
    let blob: Blob;
    try {
      blob = await asked(parts);
    } catch {
      return page(parts);
    }
    rendered('worker');
    return blob;
  };
}
