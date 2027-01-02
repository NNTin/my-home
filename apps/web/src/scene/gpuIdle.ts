import { createScope } from '../scope/scope';

export const GPU_POLL_MS = 25;
export const GPU_WAIT_MS = 10_000;
export type GpuFence = Pick<
  WebGL2RenderingContext,
  | 'fenceSync'
  | 'flush'
  | 'clientWaitSync'
  | 'deleteSync'
  | 'SYNC_GPU_COMMANDS_COMPLETE'
  | 'TIMEOUT_EXPIRED'
>;

export function gpuIdle(gl: WebGLRenderingContext | GpuFence, maxMs = GPU_WAIT_MS): Promise<void> {
  if (!('fenceSync' in gl)) return Promise.resolve();
  const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  if (!sync) return Promise.resolve();
  gl.flush();
  const started = performance.now();
  const polls = createScope();
  return new Promise((resolve) => {
    const look = () => {
      const status = gl.clientWaitSync(sync, 0, 0);
      const waiting = status === gl.TIMEOUT_EXPIRED && performance.now() - started < maxMs;
      if (waiting) return void polls.after(GPU_POLL_MS, look);
      gl.deleteSync(sync);
      resolve();
    };
    look();
  });
}
