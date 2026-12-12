import type { Clock } from '../scope/scope';

export function manualClock() {
  let time = 0;
  let next = 1;
  const timers = new Map<number, { at: number; run: () => void }>();
  const counts = { set: 0, cleared: 0 };
  const clock: Clock = {
    setTimeout(run, ms) {
      counts.set += 1;
      timers.set(next, { at: time + ms, run });
      return next++;
    },
    clearTimeout(id) {
      counts.cleared += 1;
      timers.delete(id as number);
    },
  };
  const advance = (ms: number) => {
    const end = time + ms;
    for (;;) {
      const due = [...timers].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) break;
      timers.delete(due[0]);
      time = due[1].at;
      due[1].run();
    }
    time = end;
  };
  return { clock, advance, counts, pending: () => timers.size };
}
