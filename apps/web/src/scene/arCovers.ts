import { useSyncExternalStore } from 'react';

interface Ending {
  addEventListener(type: 'end', listener: () => void, options: { once: true }): void;
}

let live = 0;
const listeners = new Set<() => void>();
const changed = () => {
  for (const listener of listeners) listener();
};

export function coversWhileLive<S extends Ending>(session: S): S {
  live += 1;
  changed();
  session.addEventListener(
    'end',
    () => {
      live -= 1;
      changed();
    },
    { once: true },
  );
  return session;
}

export const arCovers = (): boolean => live > 0;

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export const useArCovers = (): boolean => useSyncExternalStore(subscribe, arCovers);
