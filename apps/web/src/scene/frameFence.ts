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
  clear(atRest?: boolean): boolean;
  inFlight(): number;
  dispose(): void;
}

const NO_FENCE: FrameFence = { placed() {}, clear: () => true, inFlight: () => 0, dispose() {} };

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
  const signalled = (sync: WebGLSync) =>
    gl.getSyncParameter(sync, gl.SYNC_STATUS) === gl.SIGNALED || gl.isContextLost();
  return {
    placed() {
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      if (!sync) return;
      gl.flush();
      if (!fences.length) headSince = now();
      fences.push(sync);
    },
    clear(atRest = false) {
      const head = fences[0];
      const open = fences.filter((sync) => !signalled(sync));
      if (head && open[0] === head && now() - headSince >= maxMs) open.shift();
      for (const sync of fences) if (!open.includes(sync)) gl.deleteSync(sync);
      if (open[0] !== head) headSince = now();
      fences = open;
      return fences.length < (atRest ? 1 : inFlight);
    },
    inFlight: () => fences.length,
    dispose() {
      for (const sync of fences) gl.deleteSync(sync);
      fences = [];
    },
  };
}
