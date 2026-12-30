import { useSyncExternalStore } from 'react';

const holders = new Set<string>();
const listeners = new Set<() => void>();

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export const orbitHeld = (): boolean => holders.size > 0;

export function holdOrbit(holder: string, held: boolean): void {
  if (holders.has(holder) === held) return;
  if (held) holders.add(holder);
  else holders.delete(holder);
  for (const listener of listeners) listener();
}

export const useOrbitHeld = (): boolean => useSyncExternalStore(subscribe, orbitHeld);
