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
  clear(): boolean;
  dispose(): void;
}

const NO_FENCE: FrameFence = { placed() {}, clear: () => true, dispose() {} };

export function frameFence(
  gl: FrameFenceContext | NoFences,
  maxMs: number,
  now: () => number = () => performance.now(),
): FrameFence {
  if (!('fenceSync' in gl)) return NO_FENCE;
  let sync: WebGLSync | null = null;
  let since = 0;
  const drop = () => {
    if (sync) gl.deleteSync(sync);
    sync = null;
  };
  return {
    placed() {
      drop();
      sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) ?? null;
      if (!sync) return;
      gl.flush();
      since = now();
    },
    clear() {
      if (!sync) return true;
      const signalled = gl.getSyncParameter(sync, gl.SYNC_STATUS) === gl.SIGNALED;
      if (!signalled && !gl.isContextLost() && now() - since < maxMs) return false;
      drop();
      return true;
    },
    dispose: drop,
  };
}
