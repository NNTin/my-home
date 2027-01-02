import { describe, expect, it, vi } from 'vitest';
import { roomCaptured } from '../lighting/captures';
import { FRAME_KINDS, noGpuTimes } from '../quality/frameWork';
import type { Clock } from '../scope/scope';
import { manualClock } from '../test/manualClock';
import { FRAMES_IN_FLIGHT, frameFence, type FrameFenceContext } from './frameFence';
import { GPU_POLL_MS, GPU_WAIT_MS } from './gpuIdle';

const SIGNALED = 0x9119;
const UNSIGNALED = 0x9118;
const RAF_MS = 16;
const SECOND = 1000;

function slowGpu(cost: number) {
  const gpu = { at: 0, busyUntil: 0, lost: false, queued: 0 };
  const finishes = new Map<WebGLSync, number>();
  const live = new Set<WebGLSync>();
  const flush = vi.fn();
  const gl: FrameFenceContext = {
    SYNC_GPU_COMMANDS_COMPLETE: 0x9117,
    SYNC_STATUS: 0x9114,
    SIGNALED,
    fenceSync: () => {
      const sync = {};
      finishes.set(sync, gpu.busyUntil);
      live.add(sync);
      return sync;
    },
    flush,
    getSyncParameter: (sync) =>
      (finishes.get(sync) ?? Infinity) <= gpu.at ? SIGNALED : UNSIGNALED,
    deleteSync: (sync) => void (sync && live.delete(sync)),
    isContextLost: () => gpu.lost,
  };
  const submit = () => {
    gpu.busyUntil = Math.max(gpu.busyUntil, gpu.at) + cost;
    gpu.queued = Math.max(gpu.queued, gpu.busyUntil - gpu.at);
  };
  return { gl, gpu, live, flush, submit, now: () => gpu.at };
}

function frames(
  { cost, cap = GPU_WAIT_MS, inFlight = FRAMES_IN_FLIGHT }: Record<string, number>,
  asked: (ms: number) => boolean,
  untilMs: number,
  atRest: (ms: number) => boolean = () => false,
) {
  const { gl, gpu, submit, now } = slowGpu(cost ?? 0);
  const fence = frameFence(gl, cap, now, inFlight);
  const drawn: number[] = [];
  for (gpu.at = 0; gpu.at < untilMs; gpu.at += RAF_MS) {
    if (!asked(gpu.at) || !fence.clear(atRest(gpu.at))) continue;
    submit();
    fence.placed();
    drawn.push(gpu.at);
  }
  return { drawn, queued: gpu.queued };
}

describe('the frames in flight', () => {
  it('tells how many frames are on the GPU, the one just placed included, once the finished ones are cleared', () => {
    const { gl, gpu, submit, now } = slowGpu(40);
    const fence = frameFence(gl, GPU_WAIT_MS, now);
    expect(fence.inFlight()).toBe(0);
    for (let frame = 0; frame < 3; frame += 1) {
      fence.clear();
      submit();
      fence.placed();
    }
    expect(fence.inFlight()).toBe(3);
    gpu.at = 80;
    fence.clear();
    expect(fence.inFlight()).toBe(1);
    gpu.at = 120;
    fence.clear();
    expect(fence.inFlight()).toBe(0);
  });

  it('draws a second frame while the first is on the GPU, and holds a third until one has finished', () => {
    const { gl, gpu, live, flush, submit, now } = slowGpu(3000);
    const fence = frameFence(gl, GPU_WAIT_MS, now);
    expect(FRAMES_IN_FLIGHT).toBe(2);
    for (let frame = 0; frame < FRAMES_IN_FLIGHT; frame += 1) {
      expect(fence.clear()).toBe(true);
      submit();
      fence.placed();
    }
    expect(flush).toHaveBeenCalledTimes(2);
    gpu.at = 2999;
    expect(fence.clear()).toBe(false);
    gpu.at = 3000;
    expect(fence.clear()).toBe(true);
    expect(live.size).toBe(1);
  });

  it('holds a third frame while both take the GPU seconds, so a slow GPU never runs ahead', () => {
    const { gl, gpu, submit, now } = slowGpu(9000);
    const fence = frameFence(gl, GPU_WAIT_MS, now);
    submit();
    fence.placed();
    submit();
    fence.placed();
    for (const ms of [SECOND, 3000, 8999]) {
      gpu.at = ms;
      expect(fence.clear(), `${ms} ms`).toBe(false);
    }
  });

  it('lets a frame through once a fence was open for the cap, or at once when the context is lost', () => {
    const capped = slowGpu(Infinity);
    const fence = frameFence(capped.gl, GPU_WAIT_MS, capped.now, 1);
    capped.gpu.at = 5000;
    capped.submit();
    fence.placed();
    capped.gpu.at = 5000 + GPU_WAIT_MS - 1;
    expect(fence.clear()).toBe(false);
    capped.gpu.at = 5000 + GPU_WAIT_MS;
    expect(fence.clear()).toBe(true);
    expect(capped.live.size).toBe(0);
    const lost = slowGpu(Infinity);
    const held = frameFence(lost.gl, GPU_WAIT_MS, lost.now, 1);
    lost.submit();
    held.placed();
    expect(held.clear()).toBe(false);
    lost.gpu.lost = true;
    expect(held.clear()).toBe(true);
  });

  it('draws a drag that starts while a frame is on a GPU slower than the drag, as CI’s 1.2–2 s frames on SwiftShader', () => {
    const idleFrame = (ms: number) => ms === 0;
    const dragging = (ms: number) => ms >= 200 && ms < 200 + 62 * RAF_MS;
    const asked = (ms: number) => idleFrame(ms) || dragging(ms);
    const during = ({ drawn }: { drawn: number[] }) => drawn.filter(dragging).length;
    expect(during(frames({ cost: 1500 }, asked, 3000))).toBeGreaterThanOrEqual(1);
    expect(during(frames({ cost: 1500, inFlight: 1 }, asked, 3000))).toBe(0);
  });

  it('keeps a frame at rest to an idle GPU, so the second slot waits for the first frame of a move', () => {
    const { gl, gpu, submit, now } = slowGpu(3000);
    const fence = frameFence(gl, GPU_WAIT_MS, now);
    expect(fence.clear(true)).toBe(true);
    submit();
    fence.placed();
    expect(fence.clear(true)).toBe(false);
    expect(fence.clear()).toBe(true);
    gpu.at = 3000;
    expect(fence.clear(true)).toBe(true);
  });

  it('draws a walk that starts right after the refine and a frame the settle owed, as on CI’s SwiftShader', () => {
    const settling = (ms: number) => ms === 0 || ms === 6 * RAF_MS;
    const walking = (ms: number) => ms >= 200 && ms < 200 + 40 * RAF_MS;
    const asked = (ms: number) => settling(ms) || walking(ms);
    const atRest = (ms: number) => !walking(ms);
    const during = ({ drawn }: { drawn: number[] }) => drawn.filter(walking).length;
    expect(during(frames({ cost: 1500 }, asked, 3000, atRest))).toBeGreaterThanOrEqual(1);
    expect(during(frames({ cost: 1500 }, asked, 3000))).toBe(0);
  });

  it.each([3000, 8000])(
    'a GPU taking %i ms a frame holds at most two frames of work over a minute of interaction',
    (cost) => {
      const { drawn, queued } = frames({ cost }, () => true, 60_000);
      expect(queued).toBeLessThanOrEqual(FRAMES_IN_FLIGHT * cost);
      expect(drawn.length).toBeGreaterThanOrEqual(Math.floor(60_000 / (cost + RAF_MS)));
    },
  );

  it('would let the GPU run tens of seconds ahead with one frame in flight and a cap of a second: the queue a leave waited for', () => {
    const { queued } = frames({ cost: 3000, cap: SECOND, inFlight: 1 }, () => true, 60_000);
    expect(queued).toBeGreaterThan(30_000);
  });

  it('holds back every frame while a draw waits for an idle GPU, a move’s too', async () => {
    vi.useFakeTimers();
    try {
      const { gl, gpu, submit, now } = slowGpu(100);
      const fence = frameFence(gl, GPU_WAIT_MS, now);
      submit();
      fence.placed();
      let idle = false;
      const waiting = (async () => {
        await fence.idle();
        idle = true;
      })();
      expect(fence.clear()).toBe(false);
      gpu.at = 100;
      expect(fence.clear(true)).toBe(false);
      await vi.advanceTimersByTimeAsync(RAF_MS * 2);
      await waiting;
      expect(idle).toBe(true);
      expect(fence.clear(true)).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it.each(['a lost context', 'a frame open for GPU_WAIT_MS'])(
    'ends a wait for an idle GPU on %s',
    async (ending) => {
      vi.useFakeTimers();
      try {
        const { gl, gpu, submit, now } = slowGpu(60_000);
        const fence = frameFence(gl, GPU_WAIT_MS, now);
        submit();
        fence.placed();
        let idle = false;
        const waiting = (async () => {
          await fence.idle();
          idle = true;
        })();
        await vi.advanceTimersByTimeAsync(SECOND);
        expect(idle).toBe(false);
        if (ending === 'a lost context') gpu.lost = true;
        else gpu.at = GPU_WAIT_MS;
        await vi.advanceTimersByTimeAsync(RAF_MS * 2);
        await waiting;
        expect(idle).toBe(true);
      } finally {
        vi.useRealTimers();
      }
    },
  );

  it('deletes every open fence on dispose', () => {
    const { gl, live, submit, now } = slowGpu(3000);
    const fence = frameFence(gl, GPU_WAIT_MS, now);
    submit();
    fence.placed();
    submit();
    fence.placed();
    expect(live.size).toBe(2);
    fence.dispose();
    expect(live.size).toBe(0);
  });

  it('never skips without fences: on WebGL 1, or when the context makes none', async () => {
    const webgl1 = frameFence({ flush: () => undefined }, GPU_WAIT_MS, () => 0);
    webgl1.placed();
    expect(webgl1.clear()).toBe(true);
    await expect(webgl1.idle()).resolves.toBeUndefined();
    expect(webgl1.onGpu()).toEqual([]);
    expect(webgl1.gpu()).toEqual(noGpuTimes());
    const { gl, flush } = slowGpu(3000);
    const none = frameFence({ ...gl, fenceSync: () => null }, GPU_WAIT_MS, () => 0, 1);
    none.placed();
    none.placed();
    expect(none.clear()).toBe(true);
    expect(flush).not.toHaveBeenCalled();
  });
});

function watchedGpu(cost: number) {
  const slow = slowGpu(cost);
  const { clock, advance, pending } = manualClock();
  const watch: Clock = {
    setTimeout: (run, ms) => {
      const due = slow.gpu.at + ms;
      return clock.setTimeout(() => {
        slow.gpu.at = due;
        run();
      }, ms);
    },
    clearTimeout: (id) => clock.clearTimeout(id),
  };
  const to = (ms: number) => {
    advance(ms - slow.gpu.at);
    slow.gpu.at = ms;
  };
  return { ...slow, watch, to, pending };
}

describe('the GPU time of each kind of frame', () => {
  it.each([1, 8, 40, 300, 1500])(
    'reads a GPU taking %i ms a frame within half a frame turn, from the fences a move looks at',
    (cost) => {
      const { gl, gpu, submit, now } = slowGpu(cost);
      const fence = frameFence(gl, GPU_WAIT_MS, now);
      for (gpu.at = 0; gpu.at < 30_000; gpu.at += RAF_MS) {
        if (!fence.clear()) continue;
        submit();
        fence.placed({ frameKind: 'moving', interactive: true });
      }
      const { frames, ms } = fence.gpu().moving;
      expect(frames).toBeGreaterThan(10);
      expect(Math.abs(ms / frames - cost)).toBeLessThanOrEqual(RAF_MS / 2);
      expect(fence.gpu().rest).toEqual({ frames: 0, ms: 0 });
    },
  );

  it('tells each frame’s kind, a frame during which a room was captured as a capture, and which are on the GPU', () => {
    const { gl, gpu, submit, now } = slowGpu(40);
    const fence = frameFence(gl, GPU_WAIT_MS, now, 4);
    submit();
    fence.placed({ frameKind: 'moving', interactive: true });
    roomCaptured();
    submit();
    fence.placed({ frameKind: 'refine' });
    submit();
    fence.placed();
    const busy = fence.onGpu();
    expect(busy).toEqual([
      expect.objectContaining({ kind: 'moving', interactive: true, ms: undefined }),
      expect.objectContaining({ kind: 'captures', interactive: false, ms: undefined }),
      expect.objectContaining({ kind: 'rest', interactive: false, ms: undefined }),
    ]);
    for (gpu.at = RAF_MS; gpu.at <= 200; gpu.at += RAF_MS) fence.clear();
    expect(fence.onGpu()).toEqual([]);
    for (const { ms } of busy) expect(Math.abs((ms ?? 0) - 40)).toBeLessThanOrEqual(RAF_MS / 2);
    const spent = fence.gpu();
    expect(FRAME_KINDS.map((kind) => spent[kind].frames)).toEqual([1, 0, 1, 1]);
    expect(spent.moving.ms + spent.rest.ms + spent.captures.ms).toBe(120);
  });

  it('times the frames on the GPU while no frame turn looks, every GPU_POLL_MS, and stops looking once none is left', () => {
    const watched = watchedGpu(30);
    const fence = frameFence(watched.gl, GPU_WAIT_MS, watched.now, FRAMES_IN_FLIGHT, watched.watch);
    const unwatched = slowGpu(30);
    const blind = frameFence(unwatched.gl, GPU_WAIT_MS, unwatched.now);
    for (let frame = 0; frame < 2; frame += 1) {
      watched.submit();
      fence.placed();
      unwatched.submit();
      blind.placed();
    }
    expect(watched.pending()).toBe(1);
    watched.to(100);
    unwatched.gpu.at = 100;
    expect(fence.inFlight()).toBe(0);
    expect(fence.gpu().rest).toEqual({ frames: 2, ms: 62.5 });
    expect(watched.pending()).toBe(0);
    expect(blind.gpu().rest.frames).toBe(0);
    expect(GPU_POLL_MS).toBe(25);
    watched.submit();
    fence.placed();
    expect(watched.pending()).toBe(1);
    fence.dispose();
    expect(watched.pending()).toBe(0);
  });
});
