import { Thermal } from '@my-home/shared/android';
import urls from 'virtual:object-models';
import { nativePort } from '../../../native/port';
import { createScope } from '../../../scope/scope';
import { nativeClient } from '../../client';
import { cameraImageReader } from '../../hands/readback';
import { categoryOf } from './categories';
import { detectsNow, NO_ANSWER_MS, READBACK_SHORT_PX, THERMAL_EVERY_MS } from './plan';
import type { ObjectsReport } from './report';
import { ObjectsRun } from './run';
import { message, type FromWorker, type ObjectsLine, type ToWorker } from './types';

export interface ObjectsOptions {
  session: XRSession;
  gl: WebGL2RenderingContext;
  record: (line: ObjectsLine) => void;
}

export function startObjects({ session, gl, record }: ObjectsOptions) {
  const granted = (session.enabledFeatures ?? []).includes('camera-access');
  const life = createScope();
  const app = nativeClient(nativePort, life);
  const run = new ObjectsRun(granted);
  const read = granted ? cameraImageReader(session, gl, READBACK_SHORT_PX) : null;
  let worker: Worker | null = null;
  let waiting: { id: number; at: number } | null = null;
  let nextId = 0;

  const thermal = async () => {
    let status: string | undefined;
    try {
      if (nativePort.state() === 'bound')
        status = (await app.request('device.thermal', {}, Thermal)).status;
    } catch {
      status = undefined;
    }
    if (!life.ended) run.thermal(status);
  };

  const stop = (reason: string) => {
    run.unavailable(reason);
    worker?.terminate();
    waiting = null;
  };

  const answered = (data: FromWorker) => {
    if (data.type === 'loaded') return run.ready(data.ms);
    if (data.type === 'unavailable') return stop(data.error);
    if (data.id !== waiting?.id) return;
    const age = performance.now() - waiting.at;
    waiting = null;
    if (data.type === 'failed') return run.failed(data.error);
    run.detected({
      ms: data.ms,
      answerMs: age,
      categories: data.found.map(({ name }) => categoryOf(name)),
    });
    record({ kind: 'objects', ageMs: Math.round(age), found: data.found });
  };

  const load = (): Worker | null => {
    try {
      const made = new Worker(new URL('./objects-worker.ts', import.meta.url), { type: 'module' });
      life.onEnd(() => made.terminate());
      made.onmessage = ({ data }: MessageEvent<FromWorker>) => answered(data);
      made.onerror = (event) => stop(event.message || 'the worker stopped');
      made.postMessage({
        type: 'load',
        loader: urls.visionLoader,
        binary: urls.visionBinary,
        model: urls.detector,
      } satisfies ToWorker);
      void thermal();
      life.every(THERMAL_EVERY_MS, () => void thermal());
      return made;
    } catch (error) {
      stop(message(error));
      return null;
    }
  };

  return {
    get text(): string {
      if (run.state === 'waiting') return 'Objects: waiting for the home…';
      if (run.state === 'loading') return 'Objects: loading the detector…';
      if (run.state === 'running') return `Objects: detecting, ${run.answers} pictures`;
      return 'Objects: off, see the report';
    },
    frame(xrView: XRView, time: number, frame: number, settled: boolean) {
      const camera = xrView.camera ?? null;
      const state = run.frame(time, camera, settled);
      if (state === 'waiting' || state === 'stopped') return;
      worker ??= load();
      if (state !== 'running' || !worker || !camera || !read) return;
      if (waiting && performance.now() - waiting.at > NO_ANSWER_MS) {
        run.failed(`no answer in ${NO_ANSWER_MS / 1000} s`);
        waiting = null;
      }
      if (!detectsNow(frame)) return;
      if (waiting) return run.skipped();
      const from = performance.now();
      const image = read(camera);
      if (!image) return;
      run.readback(performance.now() - from, image.width, image.height);
      waiting = { id: nextId++, at: performance.now() };
      const pixels = { width: image.width, height: image.height, data: image.data.buffer };
      worker.postMessage({ type: 'detect', id: waiting.id, image: pixels } satisfies ToWorker, [
        pixels.data,
      ]);
    },
    finish(): ObjectsReport {
      life.end();
      return run.report();
    },
  };
}
