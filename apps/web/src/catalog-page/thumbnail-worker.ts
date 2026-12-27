import { provideCatalog } from '@my-home/shared';
import { allTypes } from '@my-home/shared/all-types';
import '../catalog-pieces/builders';
import { thumbnailStore } from './thumbnail-cache';
import { createThumbnails, typeThumbnailParts } from './thumbnail-keys';
import type { FromThumbnailWorker, ToThumbnailWorker } from './workerRender';

provideCatalog(allTypes);

const tell = (answer: FromThumbnailWorker) => self.postMessage(answer);

const thumbnails = createThumbnails({
  store: thumbnailStore(),
  partsOf: (typeId) => Promise.resolve(typeThumbnailParts(typeId)),
  render: async (parts) => (await import('./thumbnail-renderer')).renderThumbnail(parts),
});

async function answer({ id, typeId }: ToThumbnailWorker) {
  try {
    tell({ id, blob: await thumbnails.get(typeId) });
  } catch (error) {
    tell({ id, error: error instanceof Error ? error.message : String(error) });
  }
}

self.onmessage = ({ data }: MessageEvent<ToThumbnailWorker>) => void answer(data);
