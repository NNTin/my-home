import { afterEach, describe, expect, it, vi } from 'vitest';
import { FENCE_WAIT_MS, gpuIdle, type GpuFence } from './output';

const TIMEOUT_EXPIRED = 0x911b;
const CONDITION_SATISFIED = 0x911c;

function fakeContext(signals: () => boolean) {
  const finish = vi.fn();
  const gl: GpuFence = {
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

function idle(gl: GpuFence) {
  const wait = { done: false };
  void (async () => {
    await gpuIdle(gl, 120_000);
    wait.done = true;
  })();
  return wait;
}

afterEach(() => void vi.useRealTimers());

describe('waiting for the GPU', () => {
  it('ends a wait whose fence never signals, as on a software renderer, by finishing the GPU', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const { gl, finish } = fakeContext(() => false);
    const wait = idle(gl);
    await vi.advanceTimersByTimeAsync(FENCE_WAIT_MS - 50);
    expect(wait.done).toBe(false);
    await vi.advanceTimersByTimeAsync(100);
    expect(wait.done).toBe(true);
    expect(finish).toHaveBeenCalledTimes(1);
  });

  it('ends as soon as the fence signals, without finishing', async () => {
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
});
