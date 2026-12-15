import { Thermal } from '@my-home/shared/android';
import urls from 'virtual:object-models';
import type { WriteKind } from '../../../live-feed/publish';
import { nativePort } from '../../../native/port';
import { createScope } from '../../../scope/scope';
import { nativeClient } from '../../client';
import { cameraImageReader } from '../../hands/readback';
import type { PlanTransform } from '../frame';
import { sharedSession } from '../sharing';
import { depthCopy, depthOf } from '../xr-scan';
import { categoryOf } from './categories';
import { startPetFeed } from './pet-feed';
import { detectsNow, NO_ANSWER_MS, READBACK_SHORT_PX, THERMAL_EVERY_MS } from './plan';
import type { PictureFrame } from './position';
import { objectLines } from './report';
import { ObjectsRun } from './run';
import { checkedPlan, ObjectTracking } from './tracking';
import { message, type FromWorker, type ObjectsLine, type ToWorker } from './types';

export interface ObjectsOptions {
  session: XRSession;
  gl: WebGL2RenderingContext;
  record: (line: ObjectsLine) => void;
}

export interface Where {
  frame: XRFrame | null;
  plan: PlanTransform | null;
  floorY: number;
  checked: boolean;
}

export function startObjects({ session, gl, record }: ObjectsOptions) {
  const granted = (session.enabledFeatures ?? []).includes('camera-access');
  const life = createScope();
  const app = nativeClient(nativePort, life);
  const run = new ObjectsRun(granted);
  const tracking = new ObjectTracking();
  const writes: Record<WriteKind, number> = { pose: 0, hide: 0, keepalive: 0 };
  const read = granted ? cameraImageReader(session, gl, READBACK_SHORT_PX) : null;
  let worker: Worker | null = null;
  let waiting: { id: number; at: number; picture: PictureFrame | null } | null = null;
  let nextId = 0;
  let stopFeed: (() => void) | null = null;
  let shared = false;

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
    const { at, picture } = waiting;
    const age = performance.now() - at;
    waiting = null;
    if (data.type === 'failed') return run.failed(data.error);
    run.detected({
      ms: data.ms,
      answerMs: age,
      whole: data.view === 'whole',
      categories: data.found.map(({ name }) => categoryOf(name)),
    });
    const places = tracking.answer(at, data.found, picture);
    const found = data.found.map((one, index) => {
      const place = places[index];
      return place ? { ...one, at: place } : one;
    });
    record({ kind: 'objects', ageMs: Math.round(age), view: data.view, found });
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

  const share = () => {
    const session = sharedSession();
    if (session && !stopFeed) {
      shared = true;
      stopFeed = startPetFeed({
        homeId: session.homeId,
        read: () => tracking.readings(performance.now(), session.floor),
        onState: () => {},
        onWrite: (kind) => writes[kind]++,
      });
    }
    if (!session && stopFeed) {
      stopFeed();
      stopFeed = null;
    }
  };

  const pictureOf = (xrView: XRView, where: Where): PictureFrame | null => {
    const { frame, floorY } = where;
    const plan = checkedPlan(where.plan, where.checked);
    if (!plan) return null;
    const info = frame && depthOf(frame, xrView);
    return {
      projection: Array.from(xrView.projectionMatrix),
      transform: Array.from(xrView.transform.matrix),
      floorY,
      plan: { ...plan },
      depth: info ? depthCopy(info, session.depthDataFormat ?? null) : null,
    };
  };

  return {
    get text(): string {
      if (run.state === 'waiting') return 'Objects: waiting for the home…';
      if (run.state === 'loading') return 'Objects: loading the detector…';
      if (run.state !== 'running') return 'Objects: off, see the report';
      const seen = tracking.visible;
      return `Objects: detecting, ${run.answers} pictures${seen ? ` · ${seen} ${seen === 1 ? 'animal' : 'animals'} tracked` : ''}`;
    },
    frame(xrView: XRView, time: number, frame: number, settled: boolean, where: Where) {
      const camera = xrView.camera ?? null;
      const state = run.frame(time, camera, settled);
      if (state === 'waiting' || state === 'stopped') return;
      worker ??= load();
      if (state !== 'running' || !worker || !camera || !read) return;
      share();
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
      waiting = { id: nextId++, at: performance.now(), picture: pictureOf(xrView, where) };
      const pixels = { width: image.width, height: image.height, data: image.data.buffer };
      worker.postMessage({ type: 'detect', id: waiting.id, image: pixels } satisfies ToWorker, [
        pixels.data,
      ]);
    },
    finish(): string[] {
      stopFeed?.();
      life.end();
      return objectLines({
        ...run.report(),
        tracking: tracking.report(),
        shared: shared ? writes : null,
      });
    },
  };
}
