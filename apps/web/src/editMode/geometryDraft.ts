import { useSyncExternalStore } from 'react';

let held = false;
const listeners = new Set<() => void>();

export function holdGeometryDraft(next: boolean) {
  if (next === held) return;
  held = next;
  listeners.forEach((listener) => listener());
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

const heldNow = () => held;

export const useGeometryDraft = () => useSyncExternalStore(subscribe, heldNow, () => false);
