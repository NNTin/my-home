import { useThree } from '@react-three/fiber';
import { useMemo } from 'react';

export interface Asked {
  count: number;
  last: number;
}

export type Invalidate = (frames?: number) => void;

const asked = new Map<string, Asked>();

export function recordAsk(name: string, at = performance.now()): void {
  const seen = asked.get(name);
  if (seen) {
    seen.count += 1;
    seen.last = at;
  } else asked.set(name, { count: 1, last: at });
}

export const askedFrames = (): Record<string, Asked> =>
  Object.fromEntries([...asked].map(([name, ask]) => [name, { ...ask }]));

export function asking(name: string, invalidate: Invalidate): Invalidate {
  return (frames) => {
    recordAsk(name);
    invalidate(frames);
  };
}

export function useFrameRequest(name: string): Invalidate {
  const invalidate = useThree((s) => s.invalidate);
  return useMemo(() => asking(name, invalidate), [name, invalidate]);
}

const named = new WeakMap<Invalidate, Map<string, Invalidate>>();

export function askingAs(invalidate: Invalidate, name: string): Invalidate {
  const asks = named.get(invalidate) ?? new Map<string, Invalidate>();
  named.set(invalidate, asks);
  const known = asks.get(name);
  if (known) return known;
  const ask = asking(name, invalidate);
  asks.set(name, ask);
  return ask;
}
