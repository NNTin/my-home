import { useSyncExternalStore } from 'react';
import { canLeaveEdits } from '../routing/navigationGuard';

export type WorkbenchMode = 'edit' | 'review';

let editing = false;
const listeners = new Set<() => void>();
export function setEditMode(on: boolean) {
  if (on === editing) return;
  if (!on && !canLeaveEdits()) return;
  editing = on;
  listeners.forEach((l) => l());
}

export const isEditMode = () => editing;

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export function useEditMode(): [boolean, (on: boolean) => void] {
  return [useSyncExternalStore(subscribe, isEditMode, () => false), setEditMode];
}
