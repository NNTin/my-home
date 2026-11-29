import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createScope, inScope, latestWins, type Clock } from './scope';

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('a scope', () => {
  it('fires its timer once, after the time', () => {
    const scope = createScope();
    const run = vi.fn();
    scope.after(100, run);
    vi.advanceTimersByTime(99);
    expect(run).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    vi.advanceTimersByTime(1000);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('never fires a timer, an interval, a frame or an idle run once it has ended', () => {
    const scope = createScope();
    const run = vi.fn();
    scope.after(100, run);
    scope.every(50, run);
    scope.frame(run);
    scope.idle(run, 200);
    scope.end();
    vi.advanceTimersByTime(10_000);
    expect(run).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('starts nothing after it has ended', () => {
    const scope = createScope();
    const target = new EventTarget();
    const run = vi.fn();
    scope.end();
    scope.after(1, run);
    scope.every(1, run);
    scope.frame(run);
    scope.idle(run, 1);
    scope.listen(target, 'ping', run);
    target.dispatchEvent(new Event('ping'));
    vi.advanceTimersByTime(1000);
    expect(run).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('ends twice without harm, and runs each ending once', () => {
    const scope = createScope();
    const ending = vi.fn();
    scope.onEnd(ending);
    scope.end();
    scope.end();
    expect(ending).toHaveBeenCalledTimes(1);
    expect(scope.ended).toBe(true);
  });

  it('runs an ending at once when it has already ended, and forgets one that was taken back', () => {
    const scope = createScope();
    const kept = vi.fn();
    const forgotten = vi.fn();
    scope.onEnd(forgotten)();
    scope.end();
    scope.onEnd(kept);
    expect(kept).toHaveBeenCalledTimes(1);
    expect(forgotten).not.toHaveBeenCalled();
  });

  it('aborts its signal when it ends', () => {
    const scope = createScope();
    expect(scope.signal.aborted).toBe(false);
    scope.end();
    expect(scope.signal.aborted).toBe(true);
  });

  it('cancels one timer and keeps the others', () => {
    const scope = createScope();
    const cancelled = vi.fn();
    const kept = vi.fn();
    const cancel = scope.after(10, cancelled);
    scope.after(10, kept);
    cancel();
    cancel();
    vi.advanceTimersByTime(10);
    expect(cancelled).not.toHaveBeenCalled();
    expect(kept).toHaveBeenCalledTimes(1);
  });

  it('repeats an interval until it ends', () => {
    const scope = createScope();
    const run = vi.fn();
    scope.every(10, run);
    vi.advanceTimersByTime(35);
    expect(run).toHaveBeenCalledTimes(3);
    scope.end();
    vi.advanceTimersByTime(100);
    expect(run).toHaveBeenCalledTimes(3);
  });

  it('removes its listener when it ends, with the capture it was added with', () => {
    const scope = createScope();
    const target = new EventTarget();
    const heard = vi.fn();
    scope.listen(target, 'ping', heard, true);
    target.dispatchEvent(new Event('ping'));
    scope.end();
    target.dispatchEvent(new Event('ping'));
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it('wakes a sleeper after the time, or at once when it ends', async () => {
    const scope = createScope();
    const woke = vi.fn();
    const nap = async () => {
      await scope.sleep(100);
      woke();
    };
    void nap();
    await vi.advanceTimersByTimeAsync(100);
    expect(woke).toHaveBeenCalledTimes(1);

    void nap();
    scope.end();
    await vi.advanceTimersByTimeAsync(0);
    expect(woke).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);

    void nap();
    await vi.advanceTimersByTimeAsync(0);
    expect(woke).toHaveBeenCalledTimes(3);
  });

  it('writes nothing when it ended before its await resumed', async () => {
    const scope = createScope();
    const written: string[] = [];
    let arrive!: (value: string) => void;
    const fetched = new Promise<string>((resolve) => (arrive = resolve));
    const load = async () => {
      const value = await fetched;
      if (scope.ended) return;
      written.push(value);
    };
    const loading = load();
    scope.end();
    arrive('late');
    await loading;
    expect(written).toEqual([]);
  });

  it('falls back to a timer where the browser has no idle callback', () => {
    vi.stubGlobal('requestIdleCallback', undefined);
    const scope = createScope();
    const run = vi.fn();
    scope.idle(run, 2000);
    vi.advanceTimersByTime(1999);
    expect(run).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('keeps its timers on the clock it was given', () => {
    const waiting = new Map<number, () => void>();
    const clock: Clock = {
      setTimeout: (run) => waiting.set(waiting.size, run).size - 1,
      clearTimeout: (id) => void waiting.delete(id as number),
    };
    const scope = createScope(clock);
    const run = vi.fn();
    scope.after(10, run);
    expect(vi.getTimerCount()).toBe(0);
    expect(waiting.size).toBe(1);
    scope.end();
    expect(waiting.size).toBe(0);
  });

  it('ends its children with it, and a child ends alone', () => {
    const scope = createScope();
    const first = scope.child();
    const second = scope.child();
    first.end();
    expect(scope.ended).toBe(false);
    expect(second.ended).toBe(false);
    scope.end();
    expect(second.ended).toBe(true);
    expect(scope.child().ended).toBe(true);
  });
});

describe('inScope', () => {
  it('gives an effect a scope, and its cleanup ends it', () => {
    const run = vi.fn();
    const cleanup = inScope((scope) => void scope.after(10, run));
    cleanup();
    vi.advanceTimersByTime(10);
    expect(run).not.toHaveBeenCalled();
  });

  it('drops the failure of an async run that has ended', async () => {
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    const cleanup = inScope(async (scope) => {
      await scope.sleep(10);
      scope.signal.throwIfAborted();
    });
    cleanup();
    await vi.advanceTimersByTimeAsync(10);
    process.off('unhandledRejection', unhandled);
    expect(unhandled).not.toHaveBeenCalled();
  });
});

describe('latest wins', () => {
  it('ends the run before when the next one starts', () => {
    const runs = latestWins();
    const first = runs.start();
    const second = runs.start();
    expect(first.ended).toBe(true);
    expect(second.ended).toBe(false);
    expect(runs.current).toBe(second);
  });

  it('has a live run from the start, and ends it without starting another', () => {
    const runs = latestWins();
    const first = runs.current;
    expect(first.ended).toBe(false);
    runs.end();
    runs.end();
    expect(runs.current).toBe(first);
    expect(first.ended).toBe(true);
  });

  it('lets only the last of several runs write after their awaits', async () => {
    const runs = latestWins();
    const written: number[] = [];
    const answers: (() => void)[] = [];
    const save = async (value: number) => {
      const run = runs.start();
      await new Promise<void>((resolve) => answers.push(resolve));
      if (run.ended) return;
      written.push(value);
    };
    const all = [save(1), save(2), save(3)];
    for (const answer of answers.reverse()) answer();
    await Promise.all(all);
    expect(written).toEqual([3]);
  });

  it('makes its runs inside a scope, and they end with it', () => {
    const owner = createScope();
    const runs = latestWins(() => owner.child());
    const run = runs.start();
    owner.end();
    expect(run.ended).toBe(true);
    expect(runs.start().ended).toBe(true);
  });
});
