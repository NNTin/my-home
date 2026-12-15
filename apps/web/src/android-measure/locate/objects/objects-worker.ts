import { createDetector, type Detector } from './models';
import { message, type FromWorker, type Pixels, type ToWorker } from './types';

const tell = (answer: FromWorker) => self.postMessage(answer);

let detector: Detector | null = null;

async function load({ loader, binary, model, delegate }: Extract<ToWorker, { type: 'load' }>) {
  const from = performance.now();
  try {
    detector = await createDetector(
      { wasmLoaderPath: loader, wasmBinaryPath: binary },
      model,
      delegate,
    );
    tell({ type: 'loaded', ms: performance.now() - from, how: delegate, error: null });
  } catch (error) {
    tell({ type: 'loaded', ms: null, how: delegate, error: message(error) });
  }
}

function detect(id: number, { width, height, data }: Pixels) {
  try {
    if (!detector) throw new Error('the detector did not load');
    const from = performance.now();
    const found = detector.detect(new ImageData(new Uint8ClampedArray(data), width, height));
    tell({ type: 'detected', id, ms: performance.now() - from, found });
  } catch (error) {
    tell({ type: 'failed', id, error: message(error) });
  }
}

self.onmessage = ({ data }: MessageEvent<ToWorker>) => {
  if (data.type === 'load') void load(data);
  else detect(data.id, data.image);
};
