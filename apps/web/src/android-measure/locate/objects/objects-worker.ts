import { framed, framingOf } from './framing';
import { createDetector, type Detector } from './models';
import { message, type Found, type FromWorker, type Pixels, type ToWorker } from './types';

const tell = (answer: FromWorker) => self.postMessage(answer);

let detector: Detector | null = null;
let answers = 0;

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
  try {
    if (!detector) throw new Error('the detector did not load');
    const from = performance.now();
    const view = framingOf(answers++);
    const square = framed({ width, height, data: new Uint8ClampedArray(data) }, view);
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

self.onmessage = ({ data }: MessageEvent<ToWorker>) => {
  if (data.type === 'load') void load(data);
  else detect(data.id, data.image);
};
