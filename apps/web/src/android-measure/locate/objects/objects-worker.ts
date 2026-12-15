import { loadEdgetam, type Edgetam } from './edgetam';
import {
  createDetector,
  createEmbedder,
  createSegmenter,
  type Detector,
  type Embedder,
  type Fileset,
  type Segmenter,
} from './models';
import { keepModuleFactory } from './module-factory';
import { cropPixels } from './pixels';
import {
  heapMb,
  message,
  type FromWorker,
  type Loaded,
  type ModelName,
  type ObjectUrls,
  type Pixels,
  type ToWorker,
} from './types';

keepModuleFactory(self);

const tell = (answer: FromWorker) => self.postMessage(answer);
const imageOf = ({ width, height, data }: Pixels) =>
  new ImageData(new Uint8ClampedArray(data), width, height);

let detector: Detector | null = null;
let segmenter: Segmenter | null = null;
let embedder: Embedder | null = null;
let edgetam: Edgetam | null = null;

async function loaded<T extends { how: string }>(
  name: ModelName,
  make: () => Promise<T>,
): Promise<[T | null, Loaded]> {
  const from = performance.now();
  try {
    const made = await make();
    return [made, { name, ms: performance.now() - from, how: made.how, error: null }];
  } catch (error) {
    return [null, { name, ms: null, how: '', error: message(error) }];
  }
}

const fetchedMb = () =>
  performance
    .getEntriesByType('resource')
    .reduce((sum, entry) => sum + (entry as PerformanceResourceTiming).decodedBodySize, 0) / 1e6;

async function load(urls: ObjectUrls) {
  const fileset: Fileset = { wasmLoaderPath: urls.visionLoader, wasmBinaryPath: urls.visionBinary };
  const models: Loaded[] = [];
  let report: Loaded;
  [detector, report] = await loaded('detector', () => createDetector(fileset, urls.detector));
  models.push(report);
  [segmenter, report] = await loaded('segmenter', () => createSegmenter(fileset, urls.segmenter));
  models.push(report);
  [embedder, report] = await loaded('embedder', () => createEmbedder(fileset, urls.embedder));
  models.push(report);
  [edgetam, report] = await loaded('edgetam', () => loadEdgetam(urls));
  models.push(report);
  tell({ type: 'loaded', models, heapMb: heapMb(), fetchedMb: fetchedMb() });
}

function detect(id: number, pixels: Pixels) {
  if (!detector) throw new Error('the detector did not load');
  const from = performance.now();
  const found = detector.detect(imageOf(pixels));
  tell({ type: 'detected', id, ms: performance.now() - from, found });
}

function mask(id: number, pixels: Pixels, box: Extract<ToWorker, { type: 'mask' }>['box']) {
  if (!segmenter) throw new Error('the segmenter did not load');
  const image = imageOf(pixels);
  let from = performance.now();
  const coverage = segmenter.coverage(image, box);
  const maskMs = performance.now() - from;
  if (!embedder) {
    tell({ type: 'masked', id, maskMs, coverage, embedMs: null, dimensions: null, error: null });
    return;
  }
  const crop = cropPixels(image, box);
  from = performance.now();
  const dimensions = embedder.dimensions(
    new ImageData(new Uint8ClampedArray(crop.data), crop.width, crop.height),
  );
  const embedMs = performance.now() - from;
  tell({ type: 'masked', id, maskMs, coverage, embedMs, dimensions, error: null });
}

async function segment(
  id: number,
  pixels: Pixels,
  box: Extract<ToWorker, { type: 'edgetam' }>['box'],
) {
  if (!edgetam) throw new Error('EdgeTAM did not load');
  tell({ type: 'segmented', id, ...(await edgetam.run(imageOf(pixels), box)), error: null });
}

async function answer(data: ToWorker) {
  if (data.type === 'load') return load(data.urls);
  if (data.type === 'memory') return tell({ type: 'memory', heapMb: heapMb() });
  try {
    if (data.type === 'detect') detect(data.id, data.image);
    else if (data.type === 'mask') mask(data.id, data.image, data.box);
    else await segment(data.id, data.image, data.box);
  } catch (error) {
    tell({ type: 'failed', id: data.id, step: data.type, error: message(error) });
  }
}

self.onmessage = ({ data }: MessageEvent<ToWorker>) => void answer(data);
