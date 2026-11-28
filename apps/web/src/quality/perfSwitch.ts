import { useSyncExternalStore } from 'react';
import { perfRequested } from './PerfReadout';

const listeners = new Set<() => void>();

const read = () => perfRequested();

export function setPerfShown(next: boolean): void {
  const url = new URL(window.location.href);
  if (next) url.searchParams.set('perf', '1');
  else url.searchParams.delete('perf');
  window.history.replaceState(window.history.state, '', url);
  for (const listener of listeners) listener();
}

export function usePerfShown(): boolean {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      window.addEventListener('popstate', listener);
      return () => {
        listeners.delete(listener);
        window.removeEventListener('popstate', listener);
      };
    },
    read,
    read,
  );
}
