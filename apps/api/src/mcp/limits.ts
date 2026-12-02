import type { Limits, ToolLimit } from './registry';

const MINUTE_MS = 60_000;
const HOUR_MS = 3_600_000;

export function createLimits(now: () => Date = () => new Date()): Limits {
  const taken = new Map<string, number[]>();
  return {
    take(grantId, limit: ToolLimit) {
      const key = `${grantId} ${limit.group}`;
      const at = now().getTime();
      const calls = (taken.get(key) ?? []).filter((time) => at - time < HOUR_MS);
      const waits = (windowMs: number, most: number | undefined) => {
        if (most === undefined) return 0;
        const within = calls.filter((time) => at - time < windowMs);
        return within.length < most ? 0 : within[within.length - most]! + windowMs - at;
      };
      const wait = Math.max(waits(MINUTE_MS, limit.perMinute), waits(HOUR_MS, limit.perHour));
      if (wait <= 0) calls.push(at);
      if (calls.length > 0) taken.set(key, calls);
      else taken.delete(key);
      return Math.max(0, Math.ceil(wait / 1000));
    },
  };
}
