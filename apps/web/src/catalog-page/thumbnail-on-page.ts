import { loadPieces } from '../catalog/load';
import { chunkLoaded } from '../published/states';
import { renderThumbnail } from './renderThumbnail';
import { thumbnailStore } from './thumbnail-cache';
import { createThumbnails, typeThumbnailParts } from './thumbnail-keys';

chunkLoaded('thumbnail-on-page');

const thumbnails = createThumbnails({
  store: thumbnailStore(),
  partsOf: async (typeId) => {
    await loadPieces();
    return typeThumbnailParts(typeId);
  },
  render: (parts) => renderThumbnail(parts),
});

export const thumbnailOnPage = (typeId: string) => thumbnails.get(typeId);
