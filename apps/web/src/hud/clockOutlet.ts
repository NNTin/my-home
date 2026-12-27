import { useSyncExternalStore } from 'react';

let outlet: HTMLElement | null = null;
let hidden = false;
const listeners = new Set<() => void>();

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export function setClockOutlet(next: HTMLElement | null): void {
  outlet = next;
  for (const listener of listeners) listener();
}

export function hideClock(next: boolean): void {
  if (hidden === next) return;
  hidden = next;
  for (const listener of listeners) listener();
}

export const useClockHidden = (): boolean => useSyncExternalStore(subscribe, () => hidden);

export const useClockOutlet = (): HTMLElement | null =>
  useSyncExternalStore(subscribe, () => outlet);
