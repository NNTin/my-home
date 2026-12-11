import fc from 'fast-check';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { propertyConfig } from '../../../../packages/shared/test-fixtures/property';
import { ApiRequestError } from '../api';
import { draftQueue, type DraftQueue } from './drafts';

const RETRY_MS = 50;

type Outcome = 'ok' | 'offline' | 'unavailable' | 'refused' | 'conflict' | 'gone' | 'signed-out';

const failureOf: Record<Exclude<Outcome, 'ok'>, () => unknown> = {
  offline: () => new TypeError('Failed to fetch'),
  unavailable: () => new ApiRequestError('down', 503, undefined),
  refused: () => new ApiRequestError('no', 422, undefined),
  conflict: () => new ApiRequestError('stale', 409, undefined),
  gone: () => new ApiRequestError('gone', 404, undefined),
  'signed-out': () =>
    new ApiRequestError('expired', 0, undefined, { kind: 'signed-out', message: 'expired' }),
};

interface Model {
  last: number | undefined;
  closed: boolean;
}

interface Call {
  draft: number;
  resolve(draft: number): void;
  reject(err: unknown): void;
}

class Server {
  queue!: DraftQueue<number>;
  last: number | undefined;
  edits = 0;
  inFlight: Call[] = [];
  sent: number[] = [];
  acked: number[] = [];
  fate = new Map<number, 'refused' | 'conflict'>();
  healed = false;
  closedAfter: number | undefined;
  broken: string[] = [];

  save = (draft: number) => {
    if (this.inFlight.length > 0) this.broken.push(`${draft} sent while one was in flight`);
    const newest = Math.max(-1, ...this.acked);
    if (draft < newest) this.broken.push(`${draft} sent after ${newest} was saved`);
    if (this.closedAfter !== undefined) this.broken.push(`${draft} sent after close`);
    this.sent.push(draft);
    if (this.healed) {
      this.acked.push(draft);
      return Promise.resolve(draft);
    }
    return new Promise<number>((resolve, reject) => {
      this.inFlight.push({ draft, resolve, reject });
    });
  };

  saved = (_result: number, draft: number, latest: boolean) => {
    if (latest !== (draft === this.last)) {
      this.broken.push(`${draft} saved with latest=${latest}, last edit ${this.last}`);
    }
  };

  answer(outcome: Outcome) {
    const call = this.inFlight.shift();
    if (!call) return;
    if (outcome === 'ok') {
      this.acked.push(call.draft);
      this.fate.delete(call.draft);
      call.resolve(call.draft);
      return;
    }
    if (outcome === 'refused') this.fate.set(call.draft, 'refused');
    if (outcome === 'conflict' || outcome === 'gone') this.fate.set(call.draft, 'conflict');
    call.reject(failureOf[outcome]());
  }

  check() {
    const { state, idle } = this.queue;
    if (state.status === 'saved' && !idle) this.broken.push('saved but not idle');
    expect(this.broken).toEqual([]);
  }
}

const settle = () => vi.advanceTimersByTimeAsync(0);

class Edit implements fc.AsyncCommand<Model, Server> {
  check = () => true;
  async run(m: Model, s: Server) {
    const draft = ++s.edits;
    s.last = draft;
    if (!m.closed) m.last = draft;
    s.queue.edit(draft);
    await settle();
    s.check();
  }
  toString = () => 'edit';
}

class Answer implements fc.AsyncCommand<Model, Server> {
  constructor(readonly outcome: Outcome) {}
  check = () => true;
  async run(_: Model, s: Server) {
    s.answer(this.outcome);
    await settle();
    s.check();
  }
  toString = () => `answer ${this.outcome}`;
}

class Wait implements fc.AsyncCommand<Model, Server> {
  constructor(readonly ms: number) {}
  check = () => true;
  async run(_: Model, s: Server) {
    await vi.advanceTimersByTimeAsync(this.ms);
    s.check();
  }
  toString = () => `wait ${this.ms}`;
}

class Close implements fc.AsyncCommand<Model, Server> {
  check = (m: Readonly<Model>) => !m.closed;
  async run(m: Model, s: Server) {
    m.closed = true;
    s.queue.close();
    s.closedAfter = s.sent.length;
    await settle();
    s.check();
  }
  toString = () => 'close';
}

const outcome = fc.constantFrom<Outcome>(
  'ok',
  'ok',
  'ok',
  'offline',
  'unavailable',
  'refused',
  'conflict',
  'gone',
  'signed-out',
);

const commands = fc.commands(
  [
    fc.constant(new Edit()),
    fc.constant(new Edit()),
    outcome.map((o) => new Answer(o)),
    outcome.map((o) => new Answer(o)),
    fc.constantFrom(1, RETRY_MS - 1, RETRY_MS, 3 * RETRY_MS).map((ms) => new Wait(ms)),
    fc.constant(new Close()),
  ],
  { maxCommands: 30 },
);

async function heal(s: Server) {
  s.healed = true;
  while (s.inFlight.length > 0) {
    s.answer('ok');
    await settle();
  }
  await vi.advanceTimersByTimeAsync(2 * RETRY_MS);
  await s.queue.flush();
  await settle();
}

describe('the draft queue, under any order of edits, answers and time', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  it('saves one draft at a time, in order, and the latest edit wins once the network heals', async () => {
    await fc.assert(
      fc.asyncProperty(commands, async (cmds) => {
        vi.clearAllTimers();
        const model: Model = { last: undefined, closed: false };
        const server = new Server();
        server.queue = draftQueue<number, number>({
          save: server.save,
          saved: server.saved,
          retryMs: RETRY_MS,
        });
        await fc.asyncModelRun(() => ({ model, real: server }), cmds);
        await heal(server);
        server.check();
        const { queue } = server;
        if (model.closed) {
          expect(server.sent.length).toBe(server.closedAfter);
          return;
        }
        expect(vi.getTimerCount()).toBe(0);
        expect(queue.idle).toBe(true);
        const last = model.last;
        const fate = last === undefined ? undefined : server.fate.get(last);
        if (last === undefined) expect(queue.state.status).toBe('saved');
        else if (fate === 'refused') expect(queue.state.status).toBe('rejected');
        else if (fate === 'conflict') expect(queue.state.status).toBe('conflict');
        else {
          expect(server.acked.at(-1)).toBe(last);
          expect(queue.state).toEqual({ status: 'saved' });
        }
        queue.close();
      }),
      propertyConfig(),
    );
  });
});
