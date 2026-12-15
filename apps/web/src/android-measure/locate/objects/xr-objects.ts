import { Thermal } from '@my-home/shared/android';
import { wasmBinary, wasmLoader } from 'virtual:hand-landmarker';
import urls from 'virtual:object-models';
import { nativePort } from '../../../native/port';
import { createScope } from '../../../scope/scope';
import { nativeClient } from '../../client';
import { cameraImageReader } from '../../hands/readback';
import { ObjectsMeasure } from './measure';
import { createDetector, type Detector } from './models';
import { centralBox } from './pixels';
import {
  detectorOf,
  detectsNow,
  EDGETAM_EVERY_MS,
  MASK_EVERY_MS,
  EARLIEST_MS,
  PHASE_LABEL,
  PHASES,
  READBACK_SHORT_PX,
  SETTLE_MS,
  STEADY_MS,
  type Step,
} from './plan';
import type { ObjectsReport } from './report';
import {
  heapMb,
  message,
  type Found,
  type FromWorker,
  type ObjectsLine,
  type ToWorker,
} from './types';

export { selfCheck } from './self-check';

export interface ObjectsOptions {
  session: XRSession;
  gl: WebGL2RenderingContext;
  record: (line: ObjectsLine) => void;
  context: () => string;
}

const NO_ANSWER_MS = 30_000;
const HEAVY_EVERY_MS = { mask: MASK_EVERY_MS, edgetam: EDGETAM_EVERY_MS } as const;

const deviceGb = () => (navigator as { deviceMemory?: number }).deviceMemory ?? null;
const best = (found: readonly Found[]) =>
  [...found].sort((a, b) => b.score - a.score)[0]?.box ?? centralBox();

export function startObjects({ session, gl, record, context }: ObjectsOptions) {
  const granted = (session.enabledFeatures ?? []).includes('camera-access');
  const life = createScope();
  const app = nativeClient(nativePort, life);
  const measure = new ObjectsMeasure(granted, deviceGb(), heapMb());
  const read = granted ? cameraImageReader(session, gl, READBACK_SHORT_PX) : null;
  let worker: Worker | null = null;
  let mainDetector: Detector | null = null;
  let loading = 2;
  let workerSettled = false;
  let busy: { at: number } | null = null;
  let nextId = 0;
  let lastFound: Found[] = [];
  let lastHeavyAt = -Infinity;
  let shown: Step | null = null;
  let closed = false;

  let firstAt: number | null = null;
  let steadySince: number | null = null;

  const settled = () => {
    loading--;
    if (loading === 0) measure.waiting = 'while the session was settling';
  };

  const calm = (time: number, steady: boolean): boolean => {
    firstAt ??= time;
    if (!steady) steadySince = null;
    else steadySince ??= time;
    const waited = time - firstAt;
    if (waited >= SETTLE_MS) return true;
    return steadySince !== null && time - steadySince >= STEADY_MS && waited >= EARLIEST_MS;
  };

  const thermal = async (index: number) => {
    let status: string | undefined;
    try {
      if (nativePort.state() === 'bound')
        status = (await app.request('device.thermal', {}, Thermal)).status;
    } catch {
      status = undefined;
    }
    if (life.ended) return;
    measure.thermal(index, status);
    if (index > 0 && !measure.done) measure.thermal(index - 1, status);
  };

  const seen = (found: Found[], ageMs: number) => {
    lastFound = found;
    record({ kind: 'objects', ageMs: Math.round(ageMs), found });
  };

  const onAnswer = ({ data }: MessageEvent<FromWorker>) => {
    if (data.type === 'loaded') {
      measure.loaded(data.models, data.heapMb, data.fetchedMb, heapMb());
      workerSettled = true;
      settled();
      return;
    }
    if (data.type === 'memory') {
      measure.ended(heapMb(), data.heapMb);
      return;
    }
    const age = busy ? performance.now() - busy.at : 0;
    busy = null;
    if (data.type === 'detected') {
      measure.detectedInWorker(data.ms, age, data.found);
      seen(data.found, age);
    } else if (data.type === 'masked') measure.masked(data);
    else if (data.type === 'segmented') measure.segmented(data);
    else measure.failed(data.step, data.error);
  };

  const openWorker = () => {
    try {
      const made = new Worker(new URL('./objects-worker.ts', import.meta.url), { type: 'module' });
      made.onmessage = onAnswer;
      made.onerror = (event) => {
        measure.failed('worker', event.message || 'it stopped');
        busy = null;
        if (workerSettled) return;
        workerSettled = true;
        settled();
      };
      made.postMessage({ type: 'load', urls } satisfies ToWorker);
      worker = made;
    } catch (error) {
      measure.failed('worker', message(error));
      settled();
    }
  };

  const openMain = async () => {
    const from = performance.now();
    try {
      const made = await createDetector(
        { wasmLoaderPath: wasmLoader, wasmBinaryPath: wasmBinary },
        urls.detector,
      );
      if (life.ended) return made.close();
      mainDetector = made;
      measure.mainLoaded({
        name: 'detector',
        ms: performance.now() - from,
        how: made.how,
        error: null,
      });
    } catch (error) {
      measure.mainLoaded({ name: 'detector', ms: null, how: '', error: message(error) });
    }
    settled();
  };

  if (granted) {
    openWorker();
    void openMain();
  }

  const onMain = (image: ImageData) => {
    if (!mainDetector) return;
    const from = performance.now();
    try {
      const found = mainDetector.detect(image);
      const took = performance.now() - from;
      measure.detectedOnMain(took, found);
      seen(found, took);
    } catch (error) {
      measure.failed('detector on the main thread', message(error));
    }
  };

  const toWorker = (step: Step, image: ImageData) => {
    if (!worker) return;
    const now = performance.now();
    const pixels = { width: image.width, height: image.height, data: image.data.buffer };
    const every =
      step.phase === 'mask' || step.phase === 'edgetam' ? HEAVY_EVERY_MS[step.phase] : null;
    const heavy = every !== null && now - lastHeavyAt >= every;
    if (heavy) lastHeavyAt = now;
    const id = nextId++;
    const request: ToWorker = heavy
      ? {
          type: step.phase === 'mask' ? 'mask' : 'edgetam',
          id,
          image: pixels,
          box: best(lastFound),
        }
      : { type: 'detect', id, image: pixels };
    busy = { at: now };
    worker.postMessage(request, [pixels.data]);
  };

  const advance = (step: Step | null) => {
    if (step && step.index !== shown?.index) void thermal(step.index);
    if (measure.done && !closed) {
      closed = true;
      worker?.postMessage({ type: 'memory' } satisfies ToWorker);
      void thermal(measure.phase);
    }
    shown = step;
  };

  return {
    get text(): string {
      if (!granted) return 'Objects: no camera access';
      if (measure.done) return 'Objects: measured · end AR for the report';
      if (loading > 0) return 'Objects: loading the models…';
      if (!shown) return 'Objects: waiting for the session to settle…';
      return `Objects ${shown.index + 1}/${PHASES.length}: ${PHASE_LABEL[shown.phase]} · ${shown.totalLeftS} s left in all`;
    },
    frame(xrView: XRView, time: number, frame: number, steady: boolean) {
      const camera = xrView.camera ?? null;
      if (!measure.ready && calm(time, steady) && loading === 0) {
        measure.ready = true;
        measure.during = context();
      }
      const step = measure.frame(time, camera);
      advance(step);
      if (!step || !camera || !read) return;
      if (busy && performance.now() - busy.at > NO_ANSWER_MS) {
        measure.failed('worker', 'no answer in 30 s');
        busy = null;
      }
      const where = detectorOf(step.phase);
      if (!where || !detectsNow(frame)) return;
      if (where === 'worker' && busy) return measure.skipped();
      const from = performance.now();
      const image = read(camera);
      if (!image) return;
      measure.readback(performance.now() - from, image.width, image.height);
      if (where === 'main') onMain(image);
      else toWorker(step, image);
    },
    worked(ms: number) {
      measure.worked(ms);
    },
    finish(): ObjectsReport {
      life.end();
      worker?.terminate();
      mainDetector?.close();
      measure.ended(heapMb(), null);
      return measure.report();
    },
  };
}
