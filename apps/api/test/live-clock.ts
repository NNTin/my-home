import type { LiveClock } from '../src/live/feed';

export function manualClock() {
  let at = 0;
  const timers: { at: number; run(): void }[] = [];
  const clock: LiveClock & { advance(ms: number): void } = {
    now: () => at,
    after(ms, run) {
      const timer = { at: at + ms, run };
      timers.push(timer);
      return () => {
        const index = timers.indexOf(timer);
        if (index >= 0) timers.splice(index, 1);
      };
    },
    advance(ms) {
      const end = at + ms;
      for (;;) {
        timers.sort((a, b) => a.at - b.at);
        const next = timers[0];
        if (!next || next.at > end) break;
        timers.shift();
        at = next.at;
        next.run();
      }
      at = end;
    },
  };
  return clock;
}
