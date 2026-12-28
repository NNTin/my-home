import type { LiveMessage, LiveStatus } from '@my-home/shared/live';
import { useSyncExternalStore } from 'react';

const NONE: readonly LiveStatus[] = [];
const status = new Map<string, LiveStatus>();
const listeners = new Set<() => void>();
let shown: readonly LiveStatus[] = NONE;

function changed() {
  shown = status.size ? [...status.values()] : NONE;
  for (const listener of [...listeners]) listener();
}

export function applyLiveStatus(message: LiveMessage): void {
  if (message.type === 'snapshot') {
    if (!status.size && !message.status?.length) return;
    status.clear();
    for (const one of message.status ?? []) status.set(one.statusId, one);
  } else if (message.type === 'status') {
    for (const one of message.status) status.set(one.statusId, one);
  } else return;
  changed();
}

export function clearLiveStatus(): void {
  if (!status.size) return;
  status.clear();
  changed();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export const useLiveStatus = (): readonly LiveStatus[] =>
  useSyncExternalStore(subscribe, () => shown);
