import { roomCaptures } from '../lighting/captures';
import {
  gpuTimesOf,
  noGpuTimes,
  type FrameKind,
  type GpuTimes,
  type OnGpuFrame,
} from '../quality/frameWork';
import { createScope, type Clock } from '../scope/scope';
import { GPU_POLL_MS } from './gpuIdle';

export type FrameFenceContext = Pick<
  WebGL2RenderingContext,
  | 'fenceSync'
  | 'flush'
  | 'getSyncParameter'
  | 'deleteSync'
  | 'SYNC_GPU_COMMANDS_COMPLETE'
  | 'SYNC_STATUS'
  | 'SIGNALED'
  | 'isContextLost'
>;

type NoFences = Pick<WebGLRenderingContext, 'flush'>;

export interface FramePlaced {
  readonly frameKind?: FrameKind;
  readonly interactive?: boolean;
}

export interface FrameFence {
  placed(frame?: FramePlaced): void;
  clear(background?: boolean): boolean;
  idle(): Promise<void>;
  inFlight(): number;
  onGpu(): readonly OnGpuFrame[];
  gpu(): GpuTimes;
  dispose(): void;
}

const NO_FENCE: FrameFence = {
  placed() {},
  clear: () => true,
  idle: () => Promise.resolve(),
  inFlight: () => 0,
  onGpu: () => [],
  gpu: noGpuTimes,
  dispose() {},
};

export const FRAMES_IN_FLIGHT = 2;

interface Placed extends OnGpuFrame {
  readonly sync: WebGLSync;
  readonly at: number;
  looked: number;
  ms: number | undefined;
}

export function frameFence(
  gl: FrameFenceContext | NoFences,
  maxMs: number,
  now: () => number = () => performance.now(),
  inFlight: number = FRAMES_IN_FLIGHT,
  watch?: Clock,
): FrameFence {
  if (!('fenceSync' in gl)) return NO_FENCE;
  let fences: Placed[] = [];
  let headSince = 0;
  let signalledAt = 0;
  let captures = roomCaptures();
  let watching = false;
  const spent = noGpuTimes();
  const waits = new Set<object>();
  const polls = createScope();
  const watches = createScope(watch);
  const signalled = (sync: WebGLSync) =>
    gl.getSyncParameter(sync, gl.SYNC_STATUS) === gl.SIGNALED || gl.isContextLost();
  const timed = (done: readonly Placed[], at: number) => {
    const from = Math.max(done[0]?.at ?? at, signalledAt);
    const to = Math.max(((done.at(-1)?.looked ?? at) + at) / 2, from);
    const each = (to - from) / done.length;
    for (const frame of done) {
      frame.ms = each;
      spent[frame.kind].frames += 1;
      spent[frame.kind].ms += each;
    }
    signalledAt = to;
  };
  const open = () => {
    const at = now();
    const head = fences[0];
    const left = fences.filter((frame) => !signalled(frame.sync));
    if (head && left[0] === head && at - headSince >= maxMs) left.shift();
    const done = fences.filter((frame) => !left.includes(frame));
    if (done.length) timed(done, at);
    for (const frame of done) gl.deleteSync(frame.sync);
    for (const frame of left) frame.looked = at;
    if (left[0] !== head) headSince = at;
    fences = left;
    return fences.length;
  };
  const keepWatching = () => {
    if (!watch || watching) return;
    watching = true;
    watches.after(GPU_POLL_MS, () => {
      watching = false;
      if (open() > 0) keepWatching();
    });
  };
  return {
    placed(frame) {
      const carried = roomCaptures() !== captures;
      captures = roomCaptures();
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      if (!sync) return;
      gl.flush();
      const at = now();
      if (!fences.length) headSince = at;
      const kind = carried ? 'captures' : (frame?.frameKind ?? 'rest');
      const interactive = frame?.interactive === true;
      fences.push({ sync, kind, interactive, at, looked: at, ms: undefined });
      keepWatching();
    },
    clear(background = false) {
      const left = open();
      return waits.size === 0 && left < (background ? 1 : inFlight);
    },
    async idle() {
      const wait = {};
      const since = now();
      waits.add(wait);
      while (open() > 0 && now() - since < maxMs) await polls.sleep(GPU_POLL_MS);
      waits.delete(wait);
    },
    inFlight: () => fences.length,
    onGpu() {
      open();
      return [...fences];
    },
    gpu: () => gpuTimesOf(spent),
    dispose() {
      watches.end();
      for (const { sync } of fences) gl.deleteSync(sync);
      fences = [];
    },
  };
}
