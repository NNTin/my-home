import { loadPieces } from '../catalog/load';
import { chunkLoaded } from '../published/states';
import { typeThumbnailParts } from './preview';
import { renderThumbnail } from './renderThumbnail';
import { createThumbnails, thumbnailStore } from './thumbnail-cache';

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
