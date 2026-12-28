import type { LiveDoor, LiveEntity, LiveMessage, LiveStatus } from '@my-home/shared/live';
import { useSyncExternalStore } from 'react';

const NONE: readonly LiveEntity[] = [];
const NO_DOORS: readonly LiveDoor[] = [];
const NO_STATUS: readonly LiveStatus[] = [];

const entities = new Map<string, LiveEntity>();
const doors = new Map<string, LiveDoor>();
const status = new Map<string, LiveStatus>();
const own = new Set<string>();
const listeners = new Set<() => void>();
let remote: readonly LiveEntity[] = NONE;
let shownDoors: readonly LiveDoor[] = NO_DOORS;
let shownStatus: readonly LiveStatus[] = NO_STATUS;
let received = 0;

function changed() {
  const shown = [...entities.values()].filter(({ entityId }) => !own.has(entityId));
  remote = shown.length ? shown : NONE;
  for (const listener of [...listeners]) listener();
}

function doorsChanged() {
  shownDoors = doors.size ? [...doors.values()] : NO_DOORS;
}

function statusChanged() {
  shownStatus = status.size ? [...status.values()] : NO_STATUS;
}

export function applyLiveMessage(message: LiveMessage): void {
  received += 1;
  if (message.type === 'snapshot') {
    entities.clear();
    doors.clear();
    status.clear();
    for (const entity of message.entities) entities.set(entity.entityId, entity);
    for (const door of message.doors ?? []) doors.set(door.openingId, door);
    for (const shown of message.status ?? []) status.set(shown.statusId, shown);
    doorsChanged();
    statusChanged();
  } else if (message.type === 'pose') {
    entities.set(message.entity.entityId, message.entity);
  } else if (message.type === 'door') {
    doors.set(message.door.openingId, message.door);
    doorsChanged();
  } else if (message.type === 'status') {
    for (const shown of message.status) status.set(shown.statusId, shown);
    statusChanged();
  } else if (message.type === 'door-gone') {
    doors.delete(message.openingId);
    doorsChanged();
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
  doors: () => shownDoors,
  status: () => shownStatus,
  received: () => received,
  markOwn(entityId: string) {
    own.add(entityId);
    changed();
  },
  clear() {
    if (!entities.size && !doors.size && !status.size) return;
    entities.clear();
    doors.clear();
    status.clear();
    doorsChanged();
    statusChanged();
    changed();
  },
};

export const useLiveEntities = (): readonly LiveEntity[] =>
  useSyncExternalStore(liveFeed.subscribe, liveFeed.remote);

export const useLiveDoors = (): readonly LiveDoor[] =>
  useSyncExternalStore(liveFeed.subscribe, liveFeed.doors);

export const useLiveStatus = (): readonly LiveStatus[] =>
  useSyncExternalStore(liveFeed.subscribe, liveFeed.status);
