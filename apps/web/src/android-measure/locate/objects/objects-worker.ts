import { framed, framingOf } from './framing';
import { createDetector, type Detector } from './models';
import { message, type Found, type FromWorker, type Pixels, type ToWorker } from './types';

const tell = (answer: FromWorker) => self.postMessage(answer);

let detector: Detector | null = null;
let answers = 0;
let last: { id: number; picture: ImageData } | null = null;

const JPEG = { type: 'image/jpeg', quality: 0.85 };

async function load({ loader, binary, model }: Extract<ToWorker, { type: 'load' }>) {
  const from = performance.now();
  try {
    detector = await createDetector({ wasmLoaderPath: loader, wasmBinaryPath: binary }, model);
    tell({ type: 'loaded', ms: performance.now() - from });
  } catch (error) {
    tell({ type: 'unavailable', error: message(error) });
  }
}

function detect(id: number, { width, height, data }: Pixels) {
  const bytes = new Uint8ClampedArray(data);
  last = { id, picture: new ImageData(bytes, width, height) };
  try {
    if (!detector) throw new Error('the detector did not load');
    const from = performance.now();
    const view = framingOf(answers++);
    const square = framed({ width, height, data: bytes }, view);
    const seen = detector.detect(new ImageData(square.data, square.side, square.side));
    const found = seen.flatMap(({ box, ...one }): Found[] => {
      const placed = square.toPicture(box);
      if (!placed) return [];
      return [{ ...one, box: placed.box, ...(placed.cut && { cut: true as const }) }];
    });
    tell({ type: 'detected', id, ms: performance.now() - from, view, found });
  } catch (error) {
    tell({ type: 'failed', id, error: message(error) });
  }
}

async function crop({ id, left, top, width, height }: Extract<ToWorker, { type: 'crop' }>) {
  try {
    if (last?.id !== id) throw new Error('the picture was gone before its crop');
    const from = performance.now();
    const canvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext('2d');
    if (!context) throw new Error('no canvas for a crop');
    context.putImageData(last.picture, -left, -top, left, top, width, height);
    const blob = await canvas.convertToBlob(JPEG);
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const jpeg = btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(''));
    tell({ type: 'cropped', id, ms: performance.now() - from, jpeg });
  } catch (error) {
    tell({ type: 'uncropped', id, error: message(error) });
  }
}

self.onmessage = ({ data }: MessageEvent<ToWorker>) => {
  if (data.type === 'load') void load(data);
  else if (data.type === 'crop') void crop(data);
  else detect(data.id, data.image);
};
