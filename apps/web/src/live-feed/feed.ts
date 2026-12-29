import type { LiveDoor, LiveEntity, LiveMessage } from '@my-home/shared/live';
import { useSyncExternalStore } from 'react';

const NONE: readonly LiveEntity[] = [];
const NO_DOORS: readonly LiveDoor[] = [];

const DEPARTED = 32;

const entities = new Map<string, LiveEntity>();
const departed = new Map<string, LiveEntity>();
const doors = new Map<string, LiveDoor>();
const own = new Set<string>();
const unclaimed = new Set<string>();
let leases = 0;
const listeners = new Set<() => void>();
let remote: readonly LiveEntity[] = NONE;
let shownDoors: readonly LiveDoor[] = NO_DOORS;
let left: readonly LiveEntity[] = NONE;
let received = 0;
let snapshots = 0;

function changed() {
  const shown = [...entities.values()].filter(
    ({ entityId }) => !own.has(entityId) && !unclaimed.has(entityId),
  );
  remote = shown.length ? shown : NONE;
  for (const listener of [...listeners]) listener();
}

function departedChanged() {
  left = departed.size ? [...departed.values()] : NONE;
}

function depart(entityId: string) {
  const entity = entities.get(entityId);
  if (entity?.category !== 'agent' || own.has(entityId)) return;
  departed.delete(entityId);
  departed.set(entityId, entity);
  for (const id of departed.keys()) {
    if (departed.size <= DEPARTED) break;
    departed.delete(id);
  }
  departedChanged();
}

function doorsChanged() {
  shownDoors = doors.size ? [...doors.values()] : NO_DOORS;
}

function arrived(entityId: string, known: { has(id: string): boolean } = entities) {
  if (leases > 0 && !known.has(entityId) && !own.has(entityId)) unclaimed.add(entityId);
}

export function applyLiveMessage(message: LiveMessage): void {
  received += 1;
  if (message.type === 'snapshot') {
    snapshots += 1;
    const known = new Set(entities.keys());
    for (const { entityId } of message.entities) arrived(entityId, known);
    entities.clear();
    doors.clear();
    departed.clear();
    departedChanged();
    for (const entity of message.entities) entities.set(entity.entityId, entity);
    for (const door of message.doors ?? []) doors.set(door.openingId, door);
    doorsChanged();
  } else if (message.type === 'pose') {
    arrived(message.entity.entityId);
    entities.set(message.entity.entityId, message.entity);
    if (departed.delete(message.entity.entityId)) departedChanged();
  } else if (message.type === 'door') {
    doors.set(message.door.openingId, message.door);
    doorsChanged();
  } else if (message.type === 'door-gone') {
    doors.delete(message.openingId);
    doorsChanged();
  } else if (message.type === 'gone') {
    depart(message.entityId);
    entities.delete(message.entityId);
    unclaimed.delete(message.entityId);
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
  departed: () => left,
  received: () => received,
  snapshots: () => snapshots,
  markOwn(entityId: string) {
    own.add(entityId);
    changed();
  },
  leasing() {
    leases += 1;
    let ended = false;
    return (ownIds: readonly string[] = []) => {
      if (ended) return;
      ended = true;
      leases -= 1;
      for (const entityId of ownIds) own.add(entityId);
      if (!leases) unclaimed.clear();
      changed();
    };
  },
  clear() {
    if (!entities.size && !doors.size && !departed.size) return;
    entities.clear();
    doors.clear();
    departed.clear();
    departedChanged();
    doorsChanged();
    changed();
  },
};

export const useLiveEntities = (): readonly LiveEntity[] =>
  useSyncExternalStore(liveFeed.subscribe, liveFeed.remote);

export const useLiveDoors = (): readonly LiveDoor[] =>
  useSyncExternalStore(liveFeed.subscribe, liveFeed.doors);

export const useDepartedAgents = (): readonly LiveEntity[] =>
  useSyncExternalStore(liveFeed.subscribe, liveFeed.departed);
