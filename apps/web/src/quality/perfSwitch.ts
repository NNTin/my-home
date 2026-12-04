import { useSyncExternalStore } from 'react';
import { createScope } from '../scope/scope';

export const perfRequested = () => new URLSearchParams(window.location.search).get('perf') === '1';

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
      const scope = createScope();
      listeners.add(listener);
      scope.onEnd(() => listeners.delete(listener));
      scope.listen(window, 'popstate', listener);
      return () => scope.end();
    },
    read,
    read,
  );
}
