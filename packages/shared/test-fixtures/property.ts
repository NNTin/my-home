import type fc from 'fast-check';

export const PULL_REQUEST_SEED = 528;
export const NIGHTLY_FACTOR = 10;

export type PropertyKind = 'pure' | 'pglite';

const RUNS: Record<PropertyKind, number> = { pure: 100, pglite: 20 };

export type PropertyEnv = Partial<Record<'PROPERTY_SEED', string>>;

function nightlySeed(value: string, random: () => number): number {
  if (value === 'random') return Math.floor(random() * 2 ** 31);
  if (/^-?\d+$/.test(value)) return Number(value) | 0;
  throw new Error(`PROPERTY_SEED is "random" or an integer, not "${value}"`);
}

export function propertyConfig<T>(
  kind: PropertyKind = 'pure',
  env: PropertyEnv = process.env,
  random: () => number = Math.random,
): fc.Parameters<T> {
  const value = env.PROPERTY_SEED ?? '';
  if (value === '') return { seed: PULL_REQUEST_SEED, numRuns: RUNS[kind] };
  return { seed: nightlySeed(value, random), numRuns: RUNS[kind] * NIGHTLY_FACTOR };
}

export function propertyTimeout(baseMs: number, env: PropertyEnv = process.env): number {
  return (env.PROPERTY_SEED ?? '') === '' ? baseMs : baseMs * NIGHTLY_FACTOR;
}
