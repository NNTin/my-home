export const SLOW_VARIABLE = 'MY_HOME_SLOW';

export function slowFactor(env = process.env) {
  const raw = env[SLOW_VARIABLE];
  if (raw === undefined || raw === '') return 1;
  const factor = Number(raw);
  if (!Number.isFinite(factor) || factor < 1) {
    throw new Error(`${SLOW_VARIABLE} is a factor of 1 or more for every timeout, not "${raw}"`);
  }
  return factor;
}

export const BASE_TIMEOUTS = Object.freeze({
  PAGE: 60_000,
  APPEARS: 30_000,
  ANSWER: 20_000,
  PHOTO: 60_000,
  REACTS: 15_000,
  SHOT: 120_000,
  SETTLE: 240_000,
  RENDER: 300_000,
});

export function timeouts(env = process.env) {
  const factor = slowFactor(env);
  return Object.freeze(
    Object.fromEntries(
      Object.entries(BASE_TIMEOUTS).map(([name, ms]) => [name, Math.round(ms * factor)]),
    ),
  );
}

export const TIMEOUT = timeouts();
