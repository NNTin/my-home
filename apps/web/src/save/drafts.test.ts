import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiRequestError } from '../api';
import { sessionAnswered } from '../api/session';
import { nth } from '../test/nth';
import { attempt, SaveFailed, savedOrThrow } from './attempt';
import { DEFAULT_RETRY_MS, draftQueue, type SaveState } from './drafts';

const failed = (status: number, body?: unknown) =>
  new ApiRequestError(`failed: ${status}`, status, body);

interface Sent<D> {
  draft: D;
  answer(): void;
  fail(err: unknown): void;
}

function setup<D>(
  answers: (draft: D) => Promise<D> | undefined = () => undefined,
  retryMs = DEFAULT_RETRY_MS,
) {
  const sent: Sent<D>[] = [];
  const saved: [D, boolean][] = [];
  const refused: D[] = [];
  const changed: D[] = [];
  const states: SaveState[] = [];
  const queue = draftQueue<D, D>({
    retryMs,
    save: (draft) =>
      answers(draft) ??
      new Promise<D>((resolve, reject) => {
        sent.push({ draft, answer: () => resolve(draft), fail: reject });
      }),
    saved: (result, _draft, latest) => saved.push([result, latest]),
    refused: (_failure, draft) => refused.push(draft),
    changed: (_failure, draft) => void changed.push(draft),
    onState: (state) => states.push(state),
  });
  return { queue, sent, saved, refused, changed, states };
}

describe('the draft queue', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('saves a draft and says so', async () => {
    const { queue, sent, saved, states } = setup<string>();
    queue.edit('a');
    expect(queue.state.status).toBe('saving');
    sent[0]!.answer();
    await queue.flush();
    expect(saved).toEqual([['a', true]]);
    expect(states.map((s) => s.status)).toEqual(['pending', 'saving', 'saved']);
    expect(queue.idle).toBe(true);
  });

  it('leaves nothing running after a save: no timer, no later send', async () => {
    const { queue, sent } = setup<string>();
    queue.edit('a');
    nth(sent, 0).answer();
    await queue.flush();
    expect(vi.getTimerCount()).toBe(0);
    expect(queue.state).toStrictEqual({ status: 'saved' });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(sent).toHaveLength(1);
    expect(queue.idle).toBe(true);
  });

  it('tells each state once, stays offline through retries, and tells a new offline error', async () => {
    const { queue, sent, states } = setup<string>(() => undefined, 300);
    queue.edit('a');
    queue.edit('b');
    nth(sent, 0).fail(failed(503));
    await vi.advanceTimersByTimeAsync(0);
    expect(sent.map((s) => s.draft)).toEqual(['a']);
    await vi.advanceTimersByTimeAsync(299);
    expect(sent).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(sent.map((s) => s.draft)).toEqual(['a', 'b']);
    nth(sent, 1).fail(failed(502));
    await vi.advanceTimersByTimeAsync(300);
    nth(sent, 2).answer();
    await queue.flush();
    expect(states).toStrictEqual([
      { status: 'pending' },
      { status: 'saving' },
      { status: 'offline', error: 'failed: 503' },
      { status: 'offline', error: 'failed: 502' },
      { status: 'saved' },
    ]);
  });

  it('works without any optional callback', async () => {
    let answer = 0;
    const replies = [
      () => Promise.reject(failed(400)),
      () => Promise.reject(failed(409)),
      () => Promise.resolve('ok'),
    ];
    const queue = draftQueue<string, string>({ save: () => nth(replies, answer++)() });
    queue.edit('refused');
    await queue.flush();
    expect(queue.state).toEqual({ status: 'rejected', error: 'failed: 400' });
    queue.edit('conflicted');
    await queue.flush();
    expect(queue.state).toEqual({ status: 'conflict' });
    expect(vi.getTimerCount()).toBe(0);
    queue.edit('saved');
    await queue.flush();
    expect(queue.state).toEqual({ status: 'saved' });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('ends N rapid toggles in the last state, with one request in flight at a time', async () => {
    const { queue, sent, saved } = setup<string[]>();
    queue.edit(['wall']);
    queue.edit(['wall', 'window']);
    queue.edit(['wall']);
    queue.edit(['wall', 'door']);
    expect(sent.map((s) => s.draft)).toEqual([['wall']]);
    sent[0]!.answer();
    await vi.advanceTimersByTimeAsync(0);
    expect(sent.map((s) => s.draft)).toEqual([['wall'], ['wall', 'door']]);
    sent[1]!.answer();
    await queue.flush();
    expect(saved).toEqual([
      [['wall'], false],
      [['wall', 'door'], true],
    ]);
    expect(queue.state.status).toBe('saved');
  });

  it('never lets a save that returns after a newer edit replace the edit', async () => {
    const { queue, sent, saved } = setup<string>();
    queue.edit('first');
    queue.edit('newer');
    sent[0]!.answer();
    await vi.advanceTimersByTimeAsync(0);
    expect(saved).toEqual([['first', false]]);
    expect(queue.idle).toBe(false);
    expect(queue.state.status).toBe('saving');
    expect(sent[1]!.draft).toBe('newer');
    sent[1]!.answer();
    await queue.flush();
    expect(saved.at(-1)).toEqual(['newer', true]);
  });

  it('retries a 5xx and no answer, and only those', async () => {
    const { queue, sent, saved, states } = setup<string>();
    queue.edit('a');
    sent[0]!.fail(failed(503));
    await vi.advanceTimersByTimeAsync(0);
    expect(queue.state).toEqual({ status: 'offline', error: 'failed: 503' });
    expect(sent).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(4999);
    expect(sent).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(sent).toHaveLength(2);
    sent[1]!.fail(new TypeError('Failed to fetch'));
    await vi.advanceTimersByTimeAsync(5000);
    expect(sent).toHaveLength(3);
    sent[2]!.answer();
    await queue.flush();
    expect(saved).toEqual([['a', true]]);
    expect(states.at(-1)).toEqual({ status: 'saved' });
  });

  it('retries with the newest draft', async () => {
    const { queue, sent } = setup<string>();
    queue.edit('a');
    sent[0]!.fail(failed(500));
    await vi.advanceTimersByTimeAsync(0);
    queue.edit('b');
    expect(sent.map((s) => s.draft)).toEqual(['a', 'b']);
    expect(queue.state.status).toBe('offline');
    await vi.advanceTimersByTimeAsync(10_000);
    expect(sent).toHaveLength(2);
  });

  it('drops a refused change and does not retry it', async () => {
    const { queue, sent, refused, saved } = setup<string>();
    queue.edit('too wide');
    sent[0]!.fail(failed(422, { statusCode: 422, error: 'Unprocessable Entity', message: 'No' }));
    await queue.flush();
    expect(refused).toEqual(['too wide']);
    expect(queue.state).toEqual({ status: 'rejected', error: 'failed: 422' });
    expect(queue.idle).toBe(true);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(sent).toHaveLength(1);
    expect(saved).toEqual([]);

    queue.edit('narrower');
    expect(queue.state.status).toBe('saving');
    sent[1]!.answer();
    await queue.flush();
    expect(queue.state).toEqual({ status: 'saved' });
  });

  it('keeps a newer draft when the one before it is refused', async () => {
    const { queue, sent, refused, saved } = setup<string>();
    queue.edit('bad');
    queue.edit('good');
    sent[0]!.fail(failed(400));
    await vi.advanceTimersByTimeAsync(0);
    expect(refused).toEqual(['bad']);
    expect(sent[1]!.draft).toBe('good');
    sent[1]!.answer();
    await queue.flush();
    expect(saved).toEqual([['good', true]]);
    expect(queue.state).toEqual({ status: 'saved' });
  });

  it('says saved when a newer draft is saved after the one before it met a conflict', async () => {
    const { queue, sent, changed, saved } = setup<string>();
    queue.edit('old');
    queue.edit('new');
    sent[0]!.fail(failed(409));
    await vi.advanceTimersByTimeAsync(0);
    expect(changed).toEqual(['old']);
    expect(queue.state.status).toBe('saving');
    sent[1]!.answer();
    await queue.flush();
    expect(saved).toEqual([['new', true]]);
    expect(queue.state).toEqual({ status: 'saved' });
  });

  it('keeps saying rejected when the newer draft is refused too', async () => {
    const { queue, sent, refused } = setup<string>();
    queue.edit('bad');
    queue.edit('worse');
    sent[0]!.fail(failed(400));
    await vi.advanceTimersByTimeAsync(0);
    sent[1]!.fail(failed(422));
    await queue.flush();
    expect(refused).toEqual(['bad', 'worse']);
    expect(queue.state).toEqual({ status: 'rejected', error: 'failed: 422' });
  });

  it('stops on a conflict and on a row that is gone, and tells the owner to reload', async () => {
    for (const status of [409, 404]) {
      const { queue, sent, changed } = setup<string>();
      queue.edit('mine');
      sent[0]!.fail(failed(status));
      await queue.flush();
      expect(changed).toEqual(['mine']);
      expect(queue.state).toEqual({ status: 'conflict' });
      await vi.advanceTimersByTimeAsync(60_000);
      expect(sent).toHaveLength(1);
    }
  });

  it('keeps a draft while signed out, tries nothing meanwhile, and saves it once signed in again', async () => {
    const { queue, sent, saved } = setup<string>();
    queue.edit('a');
    sessionAnswered(false);
    sent[0]!.fail(
      new ApiRequestError('expired', 0, undefined, { kind: 'signed-out', message: 'expired' }),
    );
    await vi.advanceTimersByTimeAsync(60_000);
    expect(sent).toHaveLength(1);
    expect(queue.state.status).toBe('signed-out');
    expect(queue.idle).toBe(false);

    sessionAnswered(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(sent.map((s) => s.draft)).toEqual(['a', 'a']);
    sent[1]!.answer();
    await queue.flush();
    expect(saved).toEqual([['a', true]]);
    expect(queue.state.status).toBe('saved');
  });

  it('saves a draft that failed signed out once the sign-in came back before the failure arrived', async () => {
    const { queue, sent, saved } = setup<string>();
    queue.edit('a');
    sessionAnswered(false);
    sessionAnswered(true);
    sent[0]!.fail(
      new ApiRequestError('expired', 0, undefined, { kind: 'signed-out', message: 'expired' }),
    );
    await vi.advanceTimersByTimeAsync(0);
    expect(sent.map((s) => s.draft)).toEqual(['a', 'a']);
    sent[1]!.answer();
    await queue.flush();
    expect(saved).toEqual([['a', true]]);
    expect(queue.state.status).toBe('saved');
  });

  it('starts nothing after it is closed', async () => {
    const { queue, sent } = setup<string>();
    queue.edit('a');
    sent[0]!.fail(failed(500));
    await vi.advanceTimersByTimeAsync(0);
    queue.close();
    await vi.advanceTimersByTimeAsync(60_000);
    queue.edit('b');
    expect(sent).toHaveLength(1);
  });
});

describe('attempt', () => {
  it('returns what was saved, or the failure by its kind', async () => {
    expect(await attempt(async () => 3)).toEqual({ saved: 3 });
    expect(
      await attempt(async () => {
        throw failed(409);
      }),
    ).toEqual({ failure: { kind: 'conflict', message: 'failed: 409', conflicts: [] } });
    expect(
      await attempt(async () => {
        throw new Error('no network');
      }),
    ).toEqual({ failure: { kind: 'offline', message: 'no network' } });
  });

  it('throws the failure for a caller that hands it on', async () => {
    expect(savedOrThrow(await attempt(async () => 3))).toBe(3);
    const outcome = await attempt(async () => {
      throw failed(404);
    });
    expect(() => savedOrThrow(outcome)).toThrow(SaveFailed);
    expect(() => savedOrThrow(outcome)).toThrow('failed: 404');
  });
});
