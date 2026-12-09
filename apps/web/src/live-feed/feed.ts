import type { LiveEntity, LiveMessage } from '@my-home/shared/live';
import { useSyncExternalStore } from 'react';

const NONE: readonly LiveEntity[] = [];

const entities = new Map<string, LiveEntity>();
const own = new Set<string>();
const listeners = new Set<() => void>();
let remote: readonly LiveEntity[] = NONE;
let received = 0;

function changed() {
  const shown = [...entities.values()].filter(({ entityId }) => !own.has(entityId));
  remote = shown.length ? shown : NONE;
  for (const listener of [...listeners]) listener();
}

export function applyLiveMessage(message: LiveMessage): void {
  received += 1;
  if (message.type === 'snapshot') {
    entities.clear();
    for (const entity of message.entities) entities.set(entity.entityId, entity);
  } else if (message.type === 'pose') {
    entities.set(message.entity.entityId, message.entity);
  } else {
    entities.delete(message.entityId);
  }
  changed();
}

export const liveFeed = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
  remote: () => remote,
  received: () => received,
  markOwn(entityId: string) {
    own.add(entityId);
    changed();
  },
  clear() {
    if (!entities.size) return;
    entities.clear();
    changed();
  },
};

export const useLiveEntities = (): readonly LiveEntity[] =>
  useSyncExternalStore(liveFeed.subscribe, liveFeed.remote);
