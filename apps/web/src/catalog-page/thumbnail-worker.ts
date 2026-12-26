import { renderThumbnail, THUMBNAIL_SIZE, type ThumbnailSurface } from './renderThumbnail';
import type { FromThumbnailWorker, ToThumbnailWorker } from './workerRender';

const surface: ThumbnailSurface = {
  canvas: () => new OffscreenCanvas(THUMBNAIL_SIZE, THUMBNAIL_SIZE),
  texturesNeeded: true,
};

const tell = (answer: FromThumbnailWorker) => self.postMessage(answer);

async function render({ id, parts }: ToThumbnailWorker) {
  try {
    tell({ id, blob: await renderThumbnail(parts, surface) });
  } catch (error) {
    tell({ id, error: error instanceof Error ? error.message : String(error) });
  }
}

self.onmessage = ({ data }: MessageEvent<ToThumbnailWorker>) => void render(data);
