import { afterEach, describe, expect, it, vi } from 'vitest';
import { DRAWN_WAIT_MS, gpuIdle, type GpuFence } from './output';

const TIMEOUT_EXPIRED = 0x911b;
const CONDITION_SATISFIED = 0x911c;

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

function idle(gl: GpuFence, maxMs: number) {
  const wait = { done: false };
  void (async () => {
    await gpuIdle(gl, maxMs);
    wait.done = true;
  })();
  return wait;
}

afterEach(() => void vi.useRealTimers());

describe('waiting for the GPU', () => {
  it('ends a wait whose fence never signals at its bound, and never blocks the page on finish', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const { gl, finish } = fakeContext(() => false);
    const wait = idle(gl, DRAWN_WAIT_MS);
    await vi.advanceTimersByTimeAsync(DRAWN_WAIT_MS - 50);
    expect(wait.done).toBe(false);
    await vi.advanceTimersByTimeAsync(100);
    expect(wait.done).toBe(true);
    expect(finish).not.toHaveBeenCalled();
  });

  it('holds a drawn view for at most a second, so frames that keep coming cannot keep it from settling', () => {
    expect(DRAWN_WAIT_MS).toBeLessThanOrEqual(1000);
  });

  it('ends as soon as the fence signals', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    let signalled = false;
    const { gl, finish } = fakeContext(() => signalled);
    const wait = idle(gl, 10_000);
    await vi.advanceTimersByTimeAsync(100);
    expect(wait.done).toBe(false);
    signalled = true;
    await vi.advanceTimersByTimeAsync(50);
    expect(wait.done).toBe(true);
    expect(finish).not.toHaveBeenCalled();
  });
});
