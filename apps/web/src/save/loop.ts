import { failureOf, type Failure } from '../api';
import { session } from '../api/session';
import { createScope, latestWins } from '../scope/scope';

export type Changed = Extract<Failure, { kind: 'conflict' | 'gone' }>;
export type Refused = Extract<Failure, { kind: 'refused' }>;

export interface Work {
  run(): Promise<void>;
  changed(failure: Changed): void | Promise<void>;
  refused(failure: Refused): void;
}

export const work = (w: Work): Work => w;

export interface SaveLoopOptions {
  next(): Work | undefined;
  retryMs: number;
  begin?(): void;
  step?(): void;
  settled?(): void;
  offline(failure: Failure): void;
  rested(): void;
}

export interface SaveLoop {
  readonly running: boolean;
  readonly busy: boolean;
  readonly offline: boolean;
  readonly signedOut: boolean;
  kick(): void;
  flush(): Promise<void>;
  close(): void;
}

export function saveLoop(options: SaveLoopOptions): SaveLoop {
  const life = createScope();
  const retry = latestWins(() => life.child());
  let running: Promise<void> | undefined;
  let retryChanged: (() => void | Promise<void>) | undefined;
  let busy = false;
  let again = false;
  let offline = false;
  let signedOut = false;

  const fail = (err: unknown) => {
    const failure = failureOf(err);
    offline = true;
    signedOut = failure.kind === 'signed-out';
    options.offline(failure);
    const waiting = retry.start();
    if (!signedOut) waiting.after(options.retryMs, kick);
    else if (session.signedOut) waiting.onEnd(session.whenSignedIn(kick));
    else waiting.after(0, kick);
  };

  const online = () => {
    offline = false;
    signedOut = false;
  };

  const drain = async () => {
    options.begin?.();
    for (;;) {
      if (life.ended) return;
      if (retryChanged) {
        try {
          await retryChanged();
          retryChanged = undefined;
          online();
        } catch (error) {
          fail(error);
          return;
        } finally {
          options.settled?.();
        }
        continue;
      }
      const work = options.next();
      if (!work) return;
      options.step?.();
      try {
        await work.run();
        online();
      } catch (err) {
        const failure = failureOf(err);
        if (failure.kind === 'conflict' || failure.kind === 'gone') {
          online();
          try {
            await work.changed(failure);
          } catch (e) {
            retryChanged = () => work.changed(failure);
            fail(e);
            return;
          }
        } else if (failure.kind === 'refused') {
          online();
          work.refused(failure);
        } else {
          fail(err);
          return;
        }
      } finally {
        options.settled?.();
      }
    }
  };

  const run = async () => {
    busy = true;
    try {
      await drain();
    } finally {
      busy = false;
    }
  };

  const runToItsEnd = async () => {
    try {
      await run();
    } finally {
      running = undefined;
      options.rested();
      if (again && !offline) kick();
    }
  };

  function kick() {
    if (life.ended) return;
    if (running) {
      again = true;
      return;
    }
    retry.end();
    again = false;
    running = runToItsEnd();
  }

  return {
    get running() {
      return running !== undefined;
    },
    get busy() {
      return busy;
    },
    get offline() {
      return offline;
    },
    get signedOut() {
      return signedOut;
    },
    kick,
    async flush() {
      while (running) await running;
    },
    close() {
      life.end();
    },
  };
}
