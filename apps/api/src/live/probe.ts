import { LIVE_STATUS, type LiveStatusState } from '@my-home/shared/live';
import type { LiveClock } from './clock';

export interface Probe {
  readonly ping: () => Promise<void>;
  readonly observe: (state: LiveStatusState) => void;
  readonly failed?: (error: unknown) => void;
}

const timedOut = (clock: LiveClock, ms: number) => {
  let cancel = () => {};
  const promise = new Promise<never>((_, reject) => {
    cancel = clock.after(ms, () => reject(new Error(`no answer within ${ms} ms`)));
  });
  return { promise, cancel };
};

export function probeEvery(clock: LiveClock, { ping, observe, failed }: Probe): () => void {
  let failures = 0;
  let stopped = false;
  let next = () => {};

  const once = async () => {
    const started = clock.now();
    const timeout = timedOut(clock, LIVE_STATUS.probeTimeoutMs);
    try {
      await Promise.race([ping(), timeout.promise]);
      failures = 0;
      return clock.now() - started > LIVE_STATUS.slowMs ? 'degraded' : 'ok';
    } catch (error) {
      failures += 1;
      failed?.(error);
      return failures >= LIVE_STATUS.failuresForDown ? 'down' : 'degraded';
    } finally {
      timeout.cancel();
    }
  };

  const tick = () => {
    void once().then((state) => {
      if (stopped) return;
      observe(state);
      next = clock.after(LIVE_STATUS.probeEveryMs, tick);
    });
  };
  tick();

  return () => {
    stopped = true;
    next();
  };
}
