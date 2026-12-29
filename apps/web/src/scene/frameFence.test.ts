import { describe, expect, it, vi } from 'vitest';
import { frameFence, type FrameFenceContext } from './frameFence';
import { DRAWN_WAIT_MS } from './output';

const SIGNALED = 0x9119;
const UNSIGNALED = 0x9118;

function fakeContext(made: () => WebGLSync | null = () => ({})) {
  const state = { signalled: false, live: new Set<WebGLSync>() };
  const flush = vi.fn();
  const gl: FrameFenceContext = {
    SYNC_GPU_COMMANDS_COMPLETE: 0x9117,
    SYNC_STATUS: 0x9114,
    SIGNALED,
    fenceSync: () => {
      const sync = made();
      if (sync) state.live.add(sync);
      return sync;
    },
    flush,
    getSyncParameter: () => (state.signalled ? SIGNALED : UNSIGNALED),
    deleteSync: (sync) => void (sync && state.live.delete(sync)),
  };
  return { gl, state, flush };
}

function clock() {
  const at = { ms: 0 };
  return { at, now: () => at.ms };
}

describe('the frames in flight', () => {
  it('skips the next frame while the last one is still on the GPU, and draws once its fence signalled', () => {
    const { gl, state, flush } = fakeContext();
    const { at, now } = clock();
    const fence = frameFence(gl, DRAWN_WAIT_MS, now);
    expect(fence.clear()).toBe(true);
    fence.placed();
    expect(flush).toHaveBeenCalledTimes(1);
    at.ms = 16;
    expect(fence.clear()).toBe(false);
    at.ms = 32;
    expect(fence.clear()).toBe(false);
    state.signalled = true;
    expect(fence.clear()).toBe(true);
    expect(state.live.size).toBe(0);
    expect(fence.clear()).toBe(true);
  });

  it('draws anyway once a frame was held for the cap, so a fence that never signals cannot starve the view', () => {
    const { gl, state } = fakeContext();
    const { at, now } = clock();
    const fence = frameFence(gl, DRAWN_WAIT_MS, now);
    at.ms = 5000;
    fence.placed();
    at.ms = 5000 + DRAWN_WAIT_MS - 1;
    expect(fence.clear()).toBe(false);
    at.ms = 5000 + DRAWN_WAIT_MS;
    expect(fence.clear()).toBe(true);
    expect(state.live.size).toBe(0);
  });

  it('keeps one fence: a new frame deletes the last frame fence, and disposing deletes the last', () => {
    const { gl, state } = fakeContext();
    const fence = frameFence(gl, DRAWN_WAIT_MS, () => 0);
    fence.placed();
    fence.placed();
    expect(state.live.size).toBe(1);
    fence.dispose();
    expect(state.live.size).toBe(0);
  });

  it('never skips without fences: on WebGL 1, or when the context makes none', () => {
    const webgl1 = frameFence({ flush: () => undefined }, DRAWN_WAIT_MS, () => 0);
    webgl1.placed();
    expect(webgl1.clear()).toBe(true);
    const { gl, flush } = fakeContext(() => null);
    const none = frameFence(gl, DRAWN_WAIT_MS, () => 0);
    none.placed();
    expect(none.clear()).toBe(true);
    expect(flush).not.toHaveBeenCalled();
  });
});
