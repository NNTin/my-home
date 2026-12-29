import { describe, expect, it, vi } from 'vitest';
import { frameFence, type FrameFenceContext } from './frameFence';
import { DRAWN_WAIT_MS, FRAME_FENCE_MS } from './output';

const SIGNALED = 0x9119;
const UNSIGNALED = 0x9118;

function fakeContext(made: () => WebGLSync | null = () => ({})) {
  const state = { signalled: false, lost: false, live: new Set<WebGLSync>() };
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
    isContextLost: () => state.lost,
  };
  return { gl, state, flush };
}

function clock() {
  const at = { ms: 0 };
  return { at, now: () => at.ms };
}

function aMinuteOfFrames(cap: number, cost: number) {
  const gpu = { busyUntil: 0, queued: 0, drawn: 0 };
  const done = new Map<WebGLSync, number>();
  const { at, now } = clock();
  const gl: FrameFenceContext = {
    SYNC_GPU_COMMANDS_COMPLETE: 0x9117,
    SYNC_STATUS: 0x9114,
    SIGNALED,
    fenceSync: () => {
      const sync = {};
      done.set(sync, gpu.busyUntil);
      return sync;
    },
    flush: () => undefined,
    getSyncParameter: (sync) => ((done.get(sync) ?? 0) <= at.ms ? SIGNALED : UNSIGNALED),
    deleteSync: (sync) => void (sync && done.delete(sync)),
    isContextLost: () => false,
  };
  const fence = frameFence(gl, cap, now);
  for (at.ms = 0; at.ms < 60_000; at.ms += 16) {
    if (!fence.clear()) continue;
    gpu.busyUntil = Math.max(gpu.busyUntil, at.ms) + cost;
    fence.placed();
    gpu.drawn += 1;
    gpu.queued = Math.max(gpu.queued, gpu.busyUntil - at.ms);
  }
  return { queued: gpu.queued, drawn: gpu.drawn };
}

describe('the frames in flight', () => {
  it('skips the next frame while the last one is still on the GPU, and draws once its fence signalled', () => {
    const { gl, state, flush } = fakeContext();
    const { at, now } = clock();
    const fence = frameFence(gl, FRAME_FENCE_MS, now);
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
    const fence = frameFence(gl, FRAME_FENCE_MS, now);
    at.ms = 5000;
    fence.placed();
    at.ms = 5000 + FRAME_FENCE_MS - 1;
    expect(fence.clear()).toBe(false);
    at.ms = 5000 + FRAME_FENCE_MS;
    expect(fence.clear()).toBe(true);
    expect(state.live.size).toBe(0);
  });

  it('holds a frame that takes the GPU seconds past the settle’s wait, so a slow GPU never runs ahead of its last frame', () => {
    const { gl, state } = fakeContext();
    const { at, now } = clock();
    const fence = frameFence(gl, FRAME_FENCE_MS, now);
    fence.placed();
    for (const ms of [DRAWN_WAIT_MS, 3000, 5000, FRAME_FENCE_MS - 1]) {
      at.ms = ms;
      expect(fence.clear(), `${ms} ms`).toBe(false);
    }
    state.signalled = true;
    expect(fence.clear()).toBe(true);
  });

  it('draws at once when the context is lost, as its fence never signals', () => {
    const { gl, state } = fakeContext();
    const fence = frameFence(gl, FRAME_FENCE_MS, () => 16);
    fence.placed();
    expect(fence.clear()).toBe(false);
    state.lost = true;
    expect(fence.clear()).toBe(true);
    expect(state.live.size).toBe(0);
  });

  it.each([
    [FRAME_FENCE_MS, 3000],
    [FRAME_FENCE_MS, 8000],
  ])(
    'with a cap of %i ms, a GPU taking %i ms a frame holds at most one frame of work over a minute of frames',
    (cap, cost) => {
      const { queued, drawn } = aMinuteOfFrames(cap, cost);
      expect(queued).toBeLessThanOrEqual(cost);
      expect(drawn).toBeGreaterThanOrEqual(Math.floor(60_000 / (cost + 16)));
    },
  );

  it('lets the GPU run tens of seconds ahead with a cap at the settle’s wait: the queue a leave waited for', () => {
    expect(aMinuteOfFrames(DRAWN_WAIT_MS, 3000).queued).toBeGreaterThan(30_000);
  });

  it('keeps one fence: a new frame deletes the last frame fence, and disposing deletes the last', () => {
    const { gl, state } = fakeContext();
    const fence = frameFence(gl, FRAME_FENCE_MS, () => 0);
    fence.placed();
    fence.placed();
    expect(state.live.size).toBe(1);
    fence.dispose();
    expect(state.live.size).toBe(0);
  });

  it('never skips without fences: on WebGL 1, or when the context makes none', () => {
    const webgl1 = frameFence({ flush: () => undefined }, FRAME_FENCE_MS, () => 0);
    webgl1.placed();
    expect(webgl1.clear()).toBe(true);
    const { gl, flush } = fakeContext(() => null);
    const none = frameFence(gl, FRAME_FENCE_MS, () => 0);
    none.placed();
    expect(none.clear()).toBe(true);
    expect(flush).not.toHaveBeenCalled();
  });
});
