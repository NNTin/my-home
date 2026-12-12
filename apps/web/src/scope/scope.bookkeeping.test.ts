import { afterEach, describe, expect, it, vi } from 'vitest';
import { manualClock } from '../test/manualClock';
import { createScope, inScope } from './scope';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('what a scope keeps', () => {
  it('forgets a timer once it fired, so ending after 1,000 fired timers cancels nothing', () => {
    const { clock, advance, counts } = manualClock();
    const endings = new Set<() => void>();
    const scope = createScope(clock, endings);
    const run = vi.fn();
    for (let i = 0; i < 1000; i++) scope.after(1, run);
    expect(endings.size).toBe(1000);
    advance(1);
    expect(run).toHaveBeenCalledTimes(1000);
    expect(endings.size).toBe(0);
    scope.end();
    expect(counts.cleared).toBe(0);
  });

  it('forgets a timer it cancelled, and everything once it ended', () => {
    const { clock, counts, pending } = manualClock();
    const endings = new Set<() => void>();
    const scope = createScope(clock, endings);
    const cancel = scope.after(10, vi.fn());
    scope.after(20, vi.fn());
    scope.onEnd(vi.fn());
    cancel();
    cancel();
    expect(endings.size).toBe(2);
    expect(counts.cleared).toBe(1);
    scope.end();
    expect(endings.size).toBe(0);
    expect(pending()).toBe(0);
    expect(counts.cleared).toBe(2);
  });
});

describe('sleeping in a scope', () => {
  it('has not woken at 99 ms of a 100 ms sleep, and has at 100 ms', async () => {
    const { clock, advance } = manualClock();
    const scope = createScope(clock);
    let woke = false;
    const sleeping = async () => {
      await scope.sleep(100);
      woke = true;
    };
    void sleeping();
    await Promise.resolve();
    expect(woke).toBe(false);
    advance(99);
    await Promise.resolve();
    expect(woke).toBe(false);
    advance(1);
    await Promise.resolve();
    expect(woke).toBe(true);
  });

  it('wakes at once in a scope that has ended, and leaves no timer', async () => {
    const { clock, counts } = manualClock();
    const scope = createScope(clock);
    scope.end();
    await scope.sleep(100);
    expect(counts.set).toBe(0);
  });

  it('forgets the wake on end once it woke by itself', async () => {
    const { clock, advance } = manualClock();
    const endings = new Set<() => void>();
    const scope = createScope(clock, endings);
    const sleeping = scope.sleep(5);
    advance(5);
    await sleeping;
    expect(endings.size).toBe(0);
  });
});

describe('frames and idle runs', () => {
  const browser = () => {
    const frames = new Map<number, (time: number) => void>();
    const idles = new Map<number, () => void>();
    let next = 1;
    const cancelled: string[] = [];
    vi.stubGlobal('requestAnimationFrame', (run: (time: number) => void) => {
      frames.set(next, run);
      return next++;
    });
    vi.stubGlobal('cancelAnimationFrame', (id: number) => {
      cancelled.push(`frame ${id}`);
      frames.delete(id);
    });
    vi.stubGlobal('requestIdleCallback', (run: () => void) => {
      idles.set(next, run);
      return next++;
    });
    vi.stubGlobal('cancelIdleCallback', (id: number) => {
      cancelled.push(`idle ${id}`);
      idles.delete(id);
    });
    const flush = (time: number) => {
      for (const [id, run] of [...frames]) {
        frames.delete(id);
        run(time);
      }
      for (const [id, run] of [...idles]) {
        idles.delete(id);
        run();
      }
    };
    return { flush, cancelled, frames, idles };
  };

  it('runs a frame with its time and an idle run once, and forgets both', () => {
    const { flush, cancelled } = browser();
    const endings = new Set<() => void>();
    const scope = createScope(undefined, endings);
    const frame = vi.fn();
    const idle = vi.fn();
    scope.frame(frame);
    scope.idle(idle, 500);
    flush(16.5);
    flush(33);
    expect(frame).toHaveBeenCalledExactlyOnceWith(16.5);
    expect(idle).toHaveBeenCalledTimes(1);
    expect(endings.size).toBe(0);
    scope.end();
    expect(cancelled).toEqual([]);
  });

  it('cancels a frame and an idle run when asked, and when the scope ends', () => {
    const { flush, cancelled, frames, idles } = browser();
    const scope = createScope();
    const run = vi.fn();
    const cancelFrame = scope.frame(run);
    const cancelIdle = scope.idle(run, 500);
    cancelFrame();
    cancelIdle();
    expect(cancelled).toEqual(['frame 1', 'idle 2']);
    scope.frame(run);
    scope.idle(run, 500);
    scope.end();
    expect(cancelled).toEqual(['frame 1', 'idle 2', 'frame 3', 'idle 4']);
    expect(frames.size + idles.size).toBe(0);
    flush(0);
    expect(run).not.toHaveBeenCalled();
  });
});

describe('the failure of a run that is still live', () => {
  it('reaches the unhandled rejections', async () => {
    const held = process.listeners('unhandledRejection');
    process.removeAllListeners('unhandledRejection');
    const seen: unknown[] = [];
    process.on('unhandledRejection', (reason) => seen.push(reason));
    try {
      const failure = new Error('the save failed');
      inScope(async () => {
        await Promise.resolve();
        throw failure;
      });
      await vi.waitFor(() => expect(seen).toEqual([failure]));
    } finally {
      process.removeAllListeners('unhandledRejection');
      for (const listener of held) process.on('unhandledRejection', listener);
    }
  });
});
