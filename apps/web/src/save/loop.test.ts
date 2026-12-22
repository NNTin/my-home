import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiRequestError, type Failure } from '../api';
import { sessionAnswered } from '../api/session';
import { nth } from '../test/nth';
import {
  saveLoop,
  work,
  type Changed,
  type Refused,
  type SaveLoopOptions,
  type Work,
} from './loop';

const failed = (status: number) => new ApiRequestError(`failed: ${status}`, status, undefined);
const expired = () =>
  new ApiRequestError('expired', 0, undefined, { kind: 'signed-out', message: 'expired' });

interface Call {
  answer(): void;
  fail(err: unknown): void;
}

function setup(overrides: Partial<SaveLoopOptions> = {}) {
  const queue: string[] = [];
  const calls: Call[] = [];
  const sent: string[] = [];
  const events: string[] = [];
  const failures: Failure[] = [];
  const changedThrows = { value: false };
  const take = (): Work | undefined => {
    const name = queue.shift();
    if (name === undefined) return undefined;
    return work({
      run: () =>
        new Promise<void>((resolve, reject) => {
          sent.push(name);
          calls.push({ answer: resolve, fail: reject });
        }),
      changed: async (failure: Changed) => {
        events.push(`changed ${name} ${failure.kind}`);
        if (changedThrows.value) throw new TypeError('reload failed');
      },
      refused: (failure: Refused) => void events.push(`refused ${name} ${failure.kind}`),
    });
  };
  const nexts = { count: 0 };
  const loop = saveLoop({
    retryMs: 300,
    next: () => {
      nexts.count++;
      return take();
    },
    begin: () => void events.push('begin'),
    step: () => void events.push('step'),
    settled: () => void events.push('settled'),
    offline: (failure) => void failures.push(failure),
    rested: () => void events.push('rested'),
    ...overrides,
  });
  return { loop, queue, calls, sent, events, failures, changedThrows, nexts };
}

describe('the save loop', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    sessionAnswered(true);
  });

  it('runs every queued work item once, and leaves no timer behind', async () => {
    const { loop, queue, calls, sent, events } = setup();
    queue.push('a', 'b');
    loop.kick();
    expect(loop.running).toBe(true);
    expect(loop.busy).toBe(true);
    nth(calls, 0).answer();
    await vi.advanceTimersByTimeAsync(0);
    nth(calls, 1).answer();
    await loop.flush();
    expect(sent).toEqual(['a', 'b']);
    expect(events).toEqual(['begin', 'step', 'settled', 'step', 'settled', 'rested']);
    expect(loop).toMatchObject({ running: false, busy: false, offline: false, signedOut: false });
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(sent).toEqual(['a', 'b']);
  });

  it('goes offline on a lost connection and retries after retryMs, not before', async () => {
    const { loop, queue, calls, sent, failures } = setup();
    queue.push('a');
    loop.kick();
    nth(calls, 0).fail(new TypeError('Failed to fetch'));
    queue.unshift('a');
    await loop.flush();
    expect(loop.offline).toBe(true);
    expect(failures).toEqual([{ kind: 'offline', message: 'Failed to fetch' }]);
    await vi.advanceTimersByTimeAsync(299);
    expect(sent).toEqual(['a']);
    await vi.advanceTimersByTimeAsync(1);
    expect(sent).toEqual(['a', 'a']);
    nth(calls, 1).answer();
    await loop.flush();
    expect(loop.offline).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('never sends the next item once closed while a save is in flight', async () => {
    const { loop, queue, calls, sent, events } = setup();
    queue.push('a', 'b');
    loop.kick();
    loop.close();
    nth(calls, 0).answer();
    await loop.flush();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(sent).toEqual(['a']);
    expect(events.at(-1)).toBe('rested');
    loop.kick();
    expect(loop.running).toBe(false);
  });

  it('cancels a pending retry when closed', async () => {
    const { loop, queue, calls, sent } = setup();
    queue.push('a');
    loop.kick();
    nth(calls, 0).fail(failed(503));
    queue.unshift('a');
    await loop.flush();
    loop.close();
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(sent).toEqual(['a']);
  });

  it('hands a conflict and a gone row to changed, a refusal to refused, and goes on', async () => {
    const { loop, queue, calls, events } = setup();
    queue.push('a', 'b', 'c', 'd');
    loop.kick();
    nth(calls, 0).fail(failed(409));
    await vi.advanceTimersByTimeAsync(0);
    nth(calls, 1).fail(failed(404));
    await vi.advanceTimersByTimeAsync(0);
    nth(calls, 2).fail(failed(422));
    await vi.advanceTimersByTimeAsync(0);
    nth(calls, 3).answer();
    await loop.flush();
    expect(events.filter((e) => !['step', 'settled', 'begin', 'rested'].includes(e))).toEqual([
      'changed a conflict',
      'changed b gone',
      'refused c refused',
    ]);
    expect(loop.offline).toBe(false);
  });

  it('starts idle, online and signed in, before anything is kicked', () => {
    const { loop } = setup();
    expect(loop).toMatchObject({ running: false, busy: false, offline: false, signedOut: false });
  });

  it('is online and settled again once a retried conflict refresh succeeds with nothing queued after it', async () => {
    const { loop, queue, calls, events, changedThrows } = setup();
    changedThrows.value = true;
    queue.push('a');
    loop.kick();
    nth(calls, 0).fail(failed(409));
    await loop.flush();
    expect(loop.offline).toBe(true);
    changedThrows.value = false;
    events.length = 0;
    await vi.advanceTimersByTimeAsync(300);
    await loop.flush();
    expect(events).toEqual(['begin', 'changed a conflict', 'settled', 'rested']);
    expect(loop).toMatchObject({ running: false, busy: false, offline: false, signedOut: false });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('retries a conflict refresh with no optional callbacks', async () => {
    const reloads: (() => void)[] = [
      () => {
        throw new TypeError('reload failed');
      },
      () => undefined,
    ];
    let nexts = 0;
    let left = 1;
    const loop = saveLoop({
      retryMs: 300,
      next: () =>
        ++nexts && left-- > 0
          ? {
              run: () => Promise.reject(failed(409)),
              changed: () => reloads.shift()?.(),
              refused: () => undefined,
            }
          : undefined,
      offline: () => undefined,
      rested: () => undefined,
    });
    loop.kick();
    await loop.flush();
    expect(loop.offline).toBe(true);
    await vi.advanceTimersByTimeAsync(300);
    await loop.flush();
    expect(reloads).toEqual([]);
    expect(nexts).toBe(2);
    expect(loop).toMatchObject({ running: false, offline: false });
  });

  it('retries the conflict refresh before the next write when changed throws', async () => {
    const { loop, queue, calls, failures, changedThrows, nexts } = setup();
    changedThrows.value = true;
    queue.push('a', 'b');
    loop.kick();
    nth(calls, 0).fail(failed(409));
    await loop.flush();
    expect(loop.offline).toBe(true);
    expect(failures).toEqual([{ kind: 'offline', message: 'reload failed' }]);
    expect(nexts.count).toBe(1);
    await vi.advanceTimersByTimeAsync(300);
    expect(nexts.count).toBe(1);
    changedThrows.value = false;
    await vi.advanceTimersByTimeAsync(300);
    expect(nexts.count).toBe(2);
    nth(calls, 1).answer();
    await loop.flush();
    expect(loop.offline).toBe(false);
  });

  it('saves an edit made after the drain ended but before it rested', async () => {
    const queue: string[] = ['a'];
    const sent: string[] = [];
    let done = false;
    const loop = saveLoop({
      retryMs: 300,
      next() {
        const name = queue.shift();
        if (name === undefined && !done) {
          done = true;
          queueMicrotask(() => {
            queue.push('b');
            loop.kick();
          });
        }
        if (name === undefined) return undefined;
        return {
          run: async () => void sent.push(name),
          changed: () => undefined,
          refused: () => undefined,
        };
      },
      offline: () => undefined,
      rested: () => undefined,
    });
    loop.kick();
    await loop.flush();
    expect(sent).toEqual(['a', 'b']);
    expect(loop.running).toBe(false);
  });

  it.each([409, 404, 422])(
    'is online again once the server answers %i, so a late edit is saved',
    async (status) => {
      const replies: (() => Promise<void>)[] = [
        () => Promise.reject(failed(500)),
        () => Promise.reject(failed(status)),
        () => Promise.resolve(),
      ];
      const queue = ['a'];
      const sent: string[] = [];
      const late = [
        () => {
          queue.push('late');
          loop.kick();
        },
      ];
      const loop = saveLoop({
        retryMs: 300,
        next() {
          const name = queue.shift();
          if (name === undefined && replies.length === 1) {
            const kick = late.shift();
            if (kick) queueMicrotask(kick);
          }
          if (name === undefined) return undefined;
          return {
            run: () => {
              sent.push(name);
              return nth(replies.splice(0, 1), 0)();
            },
            changed: () => undefined,
            refused: () => undefined,
          };
        },
        offline: () => queue.unshift('a'),
        rested: () => undefined,
      });
      loop.kick();
      await loop.flush();
      expect(loop.offline).toBe(true);
      await vi.advanceTimersByTimeAsync(300);
      await loop.flush();
      expect(sent).toEqual(['a', 'a', 'late']);
      expect(loop.offline).toBe(false);
      expect(vi.getTimerCount()).toBe(0);
    },
  );

  it('is signed in again once the server answers', async () => {
    const { loop, queue, calls } = setup();
    queue.push('a');
    loop.kick();
    nth(calls, 0).fail(
      new ApiRequestError('expired', 0, undefined, { kind: 'signed-out', message: 'expired' }),
    );
    queue.unshift('a');
    await loop.flush();
    expect(loop).toMatchObject({ offline: true, signedOut: true });
    await vi.advanceTimersByTimeAsync(0);
    nth(calls, 1).fail(failed(409));
    await loop.flush();
    expect(loop).toMatchObject({ offline: false, signedOut: false });
  });

  it('keeps the work while signed out, tries nothing meanwhile, and saves it once signed in again', async () => {
    const { loop, queue, calls, sent } = setup();
    queue.push('a');
    loop.kick();
    sessionAnswered(false);
    nth(calls, 0).fail(expired());
    queue.unshift('a');
    await loop.flush();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(sent).toEqual(['a']);
    expect(loop).toMatchObject({ offline: true, signedOut: true, running: false });
    expect(vi.getTimerCount()).toBe(0);

    sessionAnswered(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(sent).toEqual(['a', 'a']);
    nth(calls, 1).answer();
    await loop.flush();
    expect(loop).toMatchObject({ offline: false, signedOut: false, running: false });
  });

  it('saves work that failed signed out once the sign-in came back before the failure arrived', async () => {
    const { loop, queue, calls, sent } = setup();
    queue.push('a');
    loop.kick();
    sessionAnswered(false);
    sessionAnswered(true);
    nth(calls, 0).fail(expired());
    queue.unshift('a');
    await loop.flush();
    await vi.advanceTimersByTimeAsync(0);
    expect(sent).toEqual(['a', 'a']);
    nth(calls, 1).answer();
    await loop.flush();
    expect(loop).toMatchObject({ offline: false, signedOut: false });
  });

  it('stops waiting for the sign-in once closed', async () => {
    const { loop, queue, calls, sent } = setup();
    queue.push('a');
    loop.kick();
    sessionAnswered(false);
    nth(calls, 0).fail(expired());
    queue.unshift('a');
    await loop.flush();
    loop.close();
    sessionAnswered(true);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(sent).toEqual(['a']);
  });

  it('leaves a kick during a failing run to the retry', async () => {
    const { loop, queue, calls, sent } = setup();
    queue.push('a');
    loop.kick();
    loop.kick();
    nth(calls, 0).fail(failed(500));
    queue.unshift('a');
    await loop.flush();
    await vi.advanceTimersByTimeAsync(0);
    expect(sent).toEqual(['a']);
    expect(loop.running).toBe(false);
    await vi.advanceTimersByTimeAsync(300);
    expect(sent).toEqual(['a', 'a']);
  });

  it('cancels the pending retry on a manual kick', async () => {
    const { loop, queue, calls, sent, nexts } = setup();
    queue.push('a');
    loop.kick();
    nth(calls, 0).fail(failed(500));
    queue.unshift('a');
    await loop.flush();
    await vi.advanceTimersByTimeAsync(100);
    loop.kick();
    nth(calls, 1).answer();
    await loop.flush();
    const after = nexts.count;
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(1000);
    expect(nexts.count).toBe(after);
    expect(sent).toEqual(['a', 'a']);
  });

  it('runs with no optional callbacks', async () => {
    let left = 1;
    const loop = saveLoop({
      retryMs: 300,
      next: () =>
        left-- > 0
          ? { run: async () => undefined, changed: () => undefined, refused: () => undefined }
          : undefined,
      offline: () => undefined,
      rested: () => undefined,
    });
    loop.kick();
    await loop.flush();
    expect(left).toBe(-1);
    expect(loop.running).toBe(false);
  });
});
