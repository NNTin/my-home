import type { LiveEntity, LiveMessage } from '@my-home/shared/live';
import { useEffect, useSyncExternalStore } from 'react';
import { inScope } from '../scope/scope';

const NONE: readonly LiveEntity[] = [];

const entities = new Map<string, LiveEntity>();
const own = new Set<string>();
const listeners = new Set<() => void>();
let remote: readonly LiveEntity[] = NONE;

function changed() {
  const shown = [...entities.values()].filter(({ entityId }) => !own.has(entityId));
  remote = shown.length ? shown : NONE;
  for (const listener of [...listeners]) listener();
}

export function applyLiveMessage(message: LiveMessage): void {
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

export function useLiveFeed(homeId: string | undefined): void {
  useEffect(() => {
    if (homeId === undefined) return;
    return inScope(async (scope) => {
      const { followLiveFeed } = await import('../live/live-follow');
      if (!scope.ended) scope.onEnd(followLiveFeed(homeId));
    });
  }, [homeId]);
}

export const useLiveEntities = (): readonly LiveEntity[] =>
  useSyncExternalStore(liveFeed.subscribe, liveFeed.remote);
