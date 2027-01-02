import { createScope } from '../scope/scope';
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

export interface FrameFence {
  placed(): void;
  clear(background?: boolean): boolean;
  idle(): Promise<void>;
  inFlight(): number;
  dispose(): void;
}

const NO_FENCE: FrameFence = {
  placed() {},
  clear: () => true,
  idle: () => Promise.resolve(),
  inFlight: () => 0,
  dispose() {},
};

export const FRAMES_IN_FLIGHT = 2;

export function frameFence(
  gl: FrameFenceContext | NoFences,
  maxMs: number,
  now: () => number = () => performance.now(),
  inFlight: number = FRAMES_IN_FLIGHT,
): FrameFence {
  if (!('fenceSync' in gl)) return NO_FENCE;
  let fences: WebGLSync[] = [];
  let headSince = 0;
  const waits = new Set<object>();
  const polls = createScope();
  const signalled = (sync: WebGLSync) =>
    gl.getSyncParameter(sync, gl.SYNC_STATUS) === gl.SIGNALED || gl.isContextLost();
  const open = () => {
    const head = fences[0];
    const left = fences.filter((sync) => !signalled(sync));
    if (head && left[0] === head && now() - headSince >= maxMs) left.shift();
    for (const sync of fences) if (!left.includes(sync)) gl.deleteSync(sync);
    if (left[0] !== head) headSince = now();
    fences = left;
    return fences.length;
  };
  return {
    placed() {
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      if (!sync) return;
      gl.flush();
      if (!fences.length) headSince = now();
      fences.push(sync);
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
    dispose() {
      for (const sync of fences) gl.deleteSync(sync);
      fences = [];
    },
  };
}
