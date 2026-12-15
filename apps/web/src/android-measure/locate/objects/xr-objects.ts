import { AppInfo, Thermal, VisionDetected, VisionReleased } from '@my-home/shared/android';
import urls from 'virtual:object-models';
import { nativePort } from '../../../native/port';
import { createScope } from '../../../scope/scope';
import { nativeClient } from '../../client';
import { cameraImageReader } from '../../hands/readback';
import { categoryOf, classifierCategoryOf } from './categories';
import { ObjectsMeasure } from './measure';
import {
  detectsNow,
  isWorkerVariant,
  JPEG_QUALITY,
  PHASE_LABEL,
  READBACK_SHORT_PX,
  variantOf,
  WORKER_VARIANTS,
  type Step,
  type WorkerVariant,
} from './plan';
import type { ObjectsReport } from './report';
import {
  heapMb,
  message,
  type Found,
  type FromEncoder,
  type FromWorker,
  type ObjectsLine,
  type Pixels,
  type ToEncoder,
  type ToWorker,
} from './types';

export interface ObjectsOptions {
  session: XRSession;
  gl: WebGL2RenderingContext;
  record: (line: ObjectsLine) => void;
}

interface Runner {
  send(image: Pixels, done: () => void): void;
  close(): void;
}

const NO_ANSWER_MS = 30_000;
const APP_MOST_MS = 10_000;

const deviceGb = () => (navigator as { deviceMemory?: number }).deviceMemory ?? null;

export function startObjects({ session, gl, record }: ObjectsOptions) {
  const granted = (session.enabledFeatures ?? []).includes('camera-access');
  const life = createScope();
  const app = nativeClient(nativePort, life);
  const measure = new ObjectsMeasure(granted, deviceGb(), heapMb());
  const read = granted ? cameraImageReader(session, gl, READBACK_SHORT_PX) : null;
  let runner: Runner | null = null;
  let busy: { at: number } | null = null;
  let shown: Step | null = null;
  let closed = false;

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

  const workerRunner = (index: number, variant: WorkerVariant): Runner => {
    const { model, delegate } = WORKER_VARIANTS[variant];
    const worker = new Worker(new URL('./objects-worker.ts', import.meta.url), { type: 'module' });
    let nextId = 0;
    let waiting: { id: number; at: number; done: () => void } | null = null;
    const settle = () => {
      const { done } = waiting ?? {};
      waiting = null;
      done?.();
    };
    worker.onmessage = ({ data }: MessageEvent<FromWorker>) => {
      if (data.type === 'loaded') {
        if (data.error === null) measure.ready(index, data);
        else measure.unavailable(index, data.error);
        return;
      }
      if (data.id !== waiting?.id) return;
      const age = performance.now() - waiting.at;
      if (data.type === 'detected') {
        measure.detected(index, {
          ms: data.ms,
          answerMs: age,
          categories: data.found.map(({ name }) => categoryOf(name)),
        });
        record({ kind: 'objects', ageMs: Math.round(age), found: data.found });
      } else measure.failed(PHASE_LABEL[variant], data.error);
      settle();
    };
    worker.onerror = (event) => {
      measure.failed(PHASE_LABEL[variant], event.message || 'the worker stopped');
      measure.unavailable(index, event.message || 'the worker stopped');
      settle();
    };
    worker.postMessage({
      type: 'load',
      loader: urls.visionLoader,
      binary: urls.visionBinary,
      model: urls[model],
      delegate,
    } satisfies ToWorker);
    return {
      send(image, done) {
        waiting = { id: nextId++, at: performance.now(), done };
        worker.postMessage({ type: 'detect', id: waiting.id, image } satisfies ToWorker, [
          image.data,
        ]);
      },
      close: () => worker.terminate(),
    };
  };

  const appRunner = (index: number): Runner => {
    const from = performance.now();
    const run = life.child();
    const encoder = new Worker(new URL('./jpeg-worker.ts', import.meta.url), { type: 'module' });
    let nextId = 0;
    let waiting: { id: number; at: number; done: () => void } | null = null;
    const settle = () => {
      const { done } = waiting ?? {};
      waiting = null;
      done?.();
    };
    const fail = (error: unknown) => {
      if (!run.ended) measure.failed(PHASE_LABEL.native, message(error));
      settle();
    };
    const detect = async (at: number, encodeMs: number, jpeg: string) => {
      try {
        const answer = await app.request('vision.detect', { jpeg }, VisionDetected, APP_MOST_MS);
        if (run.ended) return;
        const age = performance.now() - at;
        const found: Found[] = answer.objects.map(
          ({ box: [left, top, right, bottom], labels }) => ({
            name: labels[0]?.text ?? 'object',
            score: labels[0]?.confidence ?? 0,
            box: [left, top, right - left, bottom - top],
          }),
        );
        measure.detected(index, {
          ms: answer.detectMs,
          answerMs: age,
          encodeMs,
          decodeMs: answer.decodeMs,
          categories: answer.objects.map(({ labels }) => classifierCategoryOf(labels[0])),
        });
        record({ kind: 'objects', ageMs: Math.round(age), found });
        settle();
      } catch (error) {
        fail(error);
      }
    };
    encoder.onmessage = ({ data }: MessageEvent<FromEncoder>) => {
      if (data.id !== waiting?.id) return;
      if (data.type === 'failed') fail(data.error);
      else void detect(waiting.at, data.ms, data.jpeg);
    };
    encoder.onerror = (event) => fail(event.message || 'the JPEG worker stopped');
    const prepare = async () => {
      try {
        if (nativePort.state() !== 'bound') throw new Error('no channel to the app');
        const info = await app.request('app.info', {}, AppInfo);
        if (!info.methods.includes('vision.detect'))
          throw new Error(`the app ${info.versionName} cannot detect a picture of the page yet`);
        const how = `ML Kit ${info.vision?.detector ?? 'unknown'} in the app ${info.versionName}`;
        measure.ready(index, { ms: performance.now() - from, how, error: null });
      } catch (error) {
        measure.unavailable(index, message(error));
      }
    };
    const release = async () => {
      try {
        if (nativePort.state() === 'bound') await app.request('vision.release', {}, VisionReleased);
      } catch {
        return;
      }
    };
    void prepare();
    return {
      send(image, done) {
        waiting = { id: nextId++, at: performance.now(), done };
        encoder.postMessage({ id: waiting.id, image, quality: JPEG_QUALITY } satisfies ToEncoder, [
          image.data,
        ]);
      },
      close() {
        run.end();
        encoder.terminate();
        void release();
      },
    };
  };

  const open = (step: Step): Runner | null => {
    const variant = variantOf(step.phase);
    if (!variant) return null;
    try {
      return isWorkerVariant(variant) ? workerRunner(step.index, variant) : appRunner(step.index);
    } catch (error) {
      measure.unavailable(step.index, message(error));
      return null;
    }
  };

  const advance = (step: Step | null) => {
    if (step?.index !== shown?.index) {
      runner?.close();
      runner = null;
      busy = null;
      if (step) {
        void thermal(step.index);
        runner = open(step);
      }
    }
    if (measure.done && !closed) {
      closed = true;
      void thermal(measure.phase);
    }
    shown = step;
  };

  return {
    get text(): string {
      if (!granted) return 'Objects: no camera access';
      if (measure.done) return 'Objects: measured · end AR for the report';
      if (!shown) return 'Objects: waiting for the home…';
      const label = PHASE_LABEL[shown.phase];
      return shown.leftS === null
        ? `Objects: ${label}, loading…`
        : `Objects: ${label}, ${shown.leftS} s left`;
    },
    frame(xrView: XRView, time: number, frame: number, settled: boolean) {
      const camera = xrView.camera ?? null;
      const step = measure.frame(time, camera, settled);
      advance(step);
      if (!step || !camera || !read || !runner || step.state !== 'running') return;
      if (busy && performance.now() - busy.at > NO_ANSWER_MS) {
        measure.failed(PHASE_LABEL[step.phase], 'no answer in 30 s');
        busy = null;
      }
      if (!detectsNow(frame)) return;
      if (busy) return measure.skipped(step.index);
      const from = performance.now();
      const image = read(camera);
      if (!image) return;
      measure.readback(performance.now() - from, image.width, image.height);
      const sent = { at: performance.now() };
      busy = sent;
      runner.send({ width: image.width, height: image.height, data: image.data.buffer }, () => {
        if (busy === sent) busy = null;
      });
    },
    finish(): ObjectsReport {
      life.end();
      runner?.close();
      measure.ended(heapMb());
      return measure.report();
    },
  };
}
