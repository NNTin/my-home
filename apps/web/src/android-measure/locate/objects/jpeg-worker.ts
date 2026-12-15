import { base64Of } from './jpeg';
import { message, type FromEncoder, type ToEncoder } from './types';

const tell = (answer: FromEncoder) => self.postMessage(answer);

let canvas: OffscreenCanvas | null = null;

async function encode({ id, image, quality }: ToEncoder) {
  const from = performance.now();
  try {
    if (canvas?.width !== image.width || canvas.height !== image.height)
      canvas = new OffscreenCanvas(image.width, image.height);
    const context = canvas.getContext('2d');
    if (!context) throw new Error('no 2D canvas in the worker');
    context.putImageData(
      new ImageData(new Uint8ClampedArray(image.data), image.width, image.height),
      0,
      0,
    );
    const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality });
    const jpeg = base64Of(new Uint8Array(await blob.arrayBuffer()));
    tell({ type: 'encoded', id, ms: performance.now() - from, jpeg });
  } catch (error) {
    tell({ type: 'failed', id, error: message(error) });
  }
}

self.onmessage = ({ data }: MessageEvent<ToEncoder>) => void encode(data);
