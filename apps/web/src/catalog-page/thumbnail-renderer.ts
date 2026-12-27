import type { Part } from '../catalog/types';
import { chunkLoadedInWorker } from '../published/states';
import { renderThumbnail as drawn, THUMBNAIL_SIZE, type ThumbnailSurface } from './renderThumbnail';

chunkLoadedInWorker('thumbnail-renderer');

const surface: ThumbnailSurface = {
  canvas: () => new OffscreenCanvas(THUMBNAIL_SIZE, THUMBNAIL_SIZE),
  texturesNeeded: true,
};

export const renderThumbnail = (parts: readonly Part[]) => drawn(parts, surface);
