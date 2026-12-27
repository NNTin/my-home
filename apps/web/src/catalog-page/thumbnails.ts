import { catalog, type CatalogType } from '@my-home/shared';
import { useEffect, useState } from 'react';
import { loadTypes } from '../catalog/load';
import { inScope } from '../scope/scope';
import { publish } from '../published/states';
import { orNothing, thumbnailStore } from './thumbnail-cache';
import { workerRender, workersRender, type Render, type RenderedBy } from './workerRender';

export interface Thumbnailer {
  get(typeId: string): Promise<string>;
}

export function createThumbnailer({
  thumbnail,
  toUrl = (blob) => URL.createObjectURL(blob),
}: {
  thumbnail: Render;
  toUrl?(blob: Blob): string;
}): Thumbnailer {
  const urls = new Map<string, Promise<string>>();
  const load = async (typeId: string) => toUrl(await thumbnail(typeId));
  return {
    get(typeId) {
      let url = urls.get(typeId);
      if (!url) {
        url = load(typeId);
        urls.set(typeId, url);
      }
      return url;
    },
  };
}

const onPage: Render = async (typeId) =>
  (await import('./thumbnail-on-page')).thumbnailOnPage(typeId);

async function pruned() {
  await loadTypes();
  await thumbnailStore().prune?.(new Set(catalog.types.map((t) => t.id)));
}

let shared: (Thumbnailer & { warm(): void }) | undefined;
const thumbnailer = () => {
  if (shared) return shared;
  void orNothing(pruned());
  let page = false;
  const rendered = (by: RenderedBy) => {
    page ||= by === 'page';
    publish('thumbnails', page ? 'page' : 'worker');
  };
  const thumbnail = workerRender(
    () => {
      if (!workersRender()) throw new Error('this browser renders no thumbnail in a worker');
      return new Worker(new URL('./thumbnail-worker.ts', import.meta.url), { type: 'module' });
    },
    onPage,
    rendered,
  );
  return (shared = { ...createThumbnailer({ thumbnail }), warm: thumbnail.warm });
};

export const warmThumbnails = () => thumbnailer().warm();

export function useThumbnail(type: CatalogType, element: Element | null): string | undefined {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!element) return;
    return inScope((scope) => {
      const start = async () => {
        const made = await orNothing(thumbnailer().get(type.id));
        if (made !== undefined && !scope.ended) setUrl(made);
      };
      if (typeof IntersectionObserver === 'undefined') return void start();
      const observer = new IntersectionObserver(
        (entries) => {
          if (!entries.some((e) => e.isIntersecting)) return;
          observer.disconnect();
          void start();
        },
        { rootMargin: '200px' },
      );
      observer.observe(element);
      scope.onEnd(() => observer.disconnect());
    });
  }, [type, element]);
  return url;
}
