import { afterEach, describe, expect, it, vi } from 'vitest';
import { GPU_WAIT_MS, gpuIdle, type GpuFence } from './gpuIdle';

const TIMEOUT_EXPIRED = 0x911b;
const CONDITION_SATISFIED = 0x911c;
const WAIT_FAILED = 0x911d;

function fakeContext(signals: () => boolean) {
  const finish = vi.fn();
  const gl: GpuFence & { finish: () => void } = {
    SYNC_GPU_COMMANDS_COMPLETE: 0x9117,
    TIMEOUT_EXPIRED,
    fenceSync: () => ({}),
    flush: () => undefined,
    clientWaitSync: () => (signals() ? CONDITION_SATISFIED : TIMEOUT_EXPIRED),
    deleteSync: () => undefined,
    finish,
  };
  return { gl, finish };
}

function queuedGpu() {
  let busyUntil = 0;
  const done = new Map<WebGLSync, number>();
  const gl: GpuFence = {
    SYNC_GPU_COMMANDS_COMPLETE: 0x9117,
    TIMEOUT_EXPIRED,
    fenceSync: () => {
      const sync: WebGLSync = {};
      done.set(sync, busyUntil);
      return sync;
    },
    flush: () => undefined,
    clientWaitSync: (sync) =>
      (done.get(sync) ?? Infinity) <= performance.now() ? CONDITION_SATISFIED : TIMEOUT_EXPIRED,
    deleteSync: (sync) => void (sync && done.delete(sync)),
  };
  const submit = (ms: number) => void (busyUntil = Math.max(busyUntil, performance.now()) + ms);
  return { gl, submit };
}

function idle(gl: GpuFence, maxMs?: number) {
  const wait = { done: false };
  void (async () => {
    await gpuIdle(gl, maxMs);
    wait.done = true;
  })();
  return wait;
}

afterEach(() => void vi.useRealTimers());

describe('waiting for the GPU', () => {
  it('ends a wait whose fence never signals at the one cap of every wait, and never blocks the page on finish', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const { gl, finish } = fakeContext(() => false);
    const wait = idle(gl);
    await vi.advanceTimersByTimeAsync(GPU_WAIT_MS - 50);
    expect(wait.done).toBe(false);
    await vi.advanceTimersByTimeAsync(100);
    expect(wait.done).toBe(true);
    expect(finish).not.toHaveBeenCalled();
  });

  it('ends as soon as the fence signals', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    let signalled = false;
    const { gl, finish } = fakeContext(() => signalled);
    const wait = idle(gl);
    await vi.advanceTimersByTimeAsync(100);
    expect(wait.done).toBe(false);
    signalled = true;
    await vi.advanceTimersByTimeAsync(50);
    expect(wait.done).toBe(true);
    expect(finish).not.toHaveBeenCalled();
  });

  it('waits for the work handed to the GPU before it, so frames drawn while it waits cannot put it off', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const { gl, submit } = queuedGpu();
    submit(3000);
    const wait = idle(gl);
    await vi.advanceTimersByTimeAsync(1000);
    submit(5000);
    await vi.advanceTimersByTimeAsync(1900);
    expect(wait.done).toBe(false);
    await vi.advanceTimersByTimeAsync(200);
    expect(wait.done).toBe(true);
  });

  it('ends at once when the context is lost, where a wait fails', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const { gl } = fakeContext(() => false);
    const wait = idle({ ...gl, clientWaitSync: () => WAIT_FAILED });
    await vi.advanceTimersByTimeAsync(0);
    expect(wait.done).toBe(true);
  });
});
