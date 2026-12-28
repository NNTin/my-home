export interface LiveClock {
  now(): number;
  after(ms: number, run: () => void): () => void;
}

export const systemClock: LiveClock = {
  now: () => Date.now(),
  after(ms, run) {
    const timer = setTimeout(run, ms);
    timer.unref();
    return () => clearTimeout(timer);
  },
};
