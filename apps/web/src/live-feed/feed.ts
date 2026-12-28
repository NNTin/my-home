import type { LiveDoor, LiveEntity, LiveMessage } from '@my-home/shared/live';
import { useSyncExternalStore } from 'react';

const NONE: readonly LiveEntity[] = [];
const NO_DOORS: readonly LiveDoor[] = [];

const entities = new Map<string, LiveEntity>();
const doors = new Map<string, LiveDoor>();
const own = new Set<string>();
const listeners = new Set<() => void>();
let remote: readonly LiveEntity[] = NONE;
let shownDoors: readonly LiveDoor[] = NO_DOORS;
let received = 0;
let snapshots = 0;

function changed() {
  const shown = [...entities.values()].filter(({ entityId }) => !own.has(entityId));
  remote = shown.length ? shown : NONE;
  for (const listener of [...listeners]) listener();
}

function doorsChanged() {
  shownDoors = doors.size ? [...doors.values()] : NO_DOORS;
}

export function applyLiveMessage(message: LiveMessage): void {
  received += 1;
  if (message.type === 'snapshot') {
    snapshots += 1;
    entities.clear();
    doors.clear();
    for (const entity of message.entities) entities.set(entity.entityId, entity);
    for (const door of message.doors ?? []) doors.set(door.openingId, door);
    doorsChanged();
  } else if (message.type === 'pose') {
    entities.set(message.entity.entityId, message.entity);
  } else if (message.type === 'door') {
    doors.set(message.door.openingId, message.door);
    doorsChanged();
  } else if (message.type === 'door-gone') {
    doors.delete(message.openingId);
    doorsChanged();
  } else if (message.type === 'gone') {
    entities.delete(message.entityId);
  } else return;
  changed();
}

export const liveFeed = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
  remote: () => remote,
  doors: () => shownDoors,
  received: () => received,
  snapshots: () => snapshots,
  markOwn(entityId: string) {
    own.add(entityId);
    changed();
  },
  clear() {
    if (!entities.size && !doors.size) return;
    entities.clear();
    doors.clear();
    doorsChanged();
    changed();
  },
};

export const useLiveEntities = (): readonly LiveEntity[] =>
  useSyncExternalStore(liveFeed.subscribe, liveFeed.remote);

export const useLiveDoors = (): readonly LiveDoor[] =>
  useSyncExternalStore(liveFeed.subscribe, liveFeed.doors);
