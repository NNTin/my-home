import type { Failure } from '../api';
import { saveLoop, type Changed, type Refused } from './loop';

export type SaveStatus =
  'saved' | 'pending' | 'saving' | 'offline' | 'signed-out' | 'rejected' | 'conflict';

export interface SaveState {
  status: SaveStatus;
  error?: string;
}

export interface DraftQueueOptions<D, R> {
  save(draft: D): Promise<R>;
  retryMs?: number;
  saved?(result: R, draft: D, latest: boolean): void;
  changed?(failure: Changed, draft: D): void | Promise<void>;
  refused?(failure: Refused, draft: D): void;
  onState?(state: SaveState): void;
}

export interface DraftQueue<D> {
  readonly state: SaveState;
  readonly idle: boolean;
  edit(draft: D): void;
  flush(): Promise<void>;
  close(): void;
}

export const DEFAULT_RETRY_MS = 5000;

export function draftQueue<D, R>(options: DraftQueueOptions<D, R>): DraftQueue<D> {
  let waiting: { draft: D } | undefined;
  let stopped: Pick<SaveState, 'status' | 'error'> | undefined;
  let error: string | undefined;
  let state: SaveState = { status: 'saved' };

  const update = () => {
    let next: SaveState;
    if (loop.busy && waiting) next = { status: 'saving' };
    else if (loop.signedOut && waiting) next = { status: 'signed-out' };
    else if (loop.offline && waiting) next = { status: 'offline' };
    else if (waiting) next = { status: 'pending' };
    else next = stopped ?? { status: 'saved' };
    if (next.status === 'offline' && error !== undefined) next = { ...next, error };
    if (next.status === state.status && next.error === state.error) return;
    state = next;
    options.onState?.(state);
  };

  const leave = (sent: { draft: D }) => {
    if (waiting === sent) waiting = undefined;
  };

  const loop = saveLoop({
    retryMs: options.retryMs ?? DEFAULT_RETRY_MS,
    next() {
      const sent = waiting;
      if (!sent) return undefined;
      return {
        async run() {
          const result = await options.save(sent.draft);
          leave(sent);
          stopped = undefined;
          options.saved?.(result, sent.draft, waiting === undefined);
        },
        async changed(failure) {
          leave(sent);
          stopped = { status: 'conflict' };
          await options.changed?.(failure, sent.draft);
        },
        refused(failure) {
          leave(sent);
          stopped = { status: 'rejected', error: failure.message };
          options.refused?.(failure, sent.draft);
        },
      };
    },
    step: update,
    offline(failure: Failure) {
      error = failure.message;
    },
    rested: update,
  });

  return {
    get state() {
      return state;
    },
    get idle() {
      return !loop.running && waiting === undefined;
    },
    edit(draft) {
      waiting = { draft };
      stopped = undefined;
      update();
      loop.kick();
    },
    flush: () => loop.flush(),
    close: () => loop.close(),
  };
}
