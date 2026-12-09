import { LiveMessage, type LiveEntity } from '@my-home/shared/live';
import { useEffect, useSyncExternalStore } from 'react';
import { liveStreamUrl } from '../api/live';
import { session } from '../api/session';
import { createScope, type Clock, realClock } from '../scope/scope';

export interface LiveSource extends EventTarget {
  readonly readyState: number;
  close(): void;
}

export type OpenStream = (url: string) => LiveSource | undefined;

const CLOSED = 2;
const RETRY_MS = 5000;
const MAX_RETRY_MS = 60_000;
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

function readMessage(data: unknown): LiveMessage | undefined {
  if (typeof data !== 'string') return undefined;
  try {
    const parsed = LiveMessage.safeParse(JSON.parse(data));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

const openEventSource: OpenStream = (url) =>
  typeof EventSource === 'undefined' ? undefined : new EventSource(url);

export function followLiveFeed(
  homeId: string,
  open: OpenStream = openEventSource,
  clock: Clock = realClock,
): () => void {
  const scope = createScope(clock);
  let wait = RETRY_MS;
  const connect = () => {
    if (scope.ended) return;
    if (session.signedOut) return void scope.after(wait, connect);
    const source = open(liveStreamUrl(homeId));
    if (!source) return;
    const run = scope.child();
    run.onEnd(() => source.close());
    run.listen(source, 'message', (event) => {
      const message = readMessage((event as MessageEvent<unknown>).data);
      if (!message) return;
      wait = RETRY_MS;
      applyLiveMessage(message);
    });
    run.listen(source, 'error', () => {
      liveFeed.clear();
      if (source.readyState !== CLOSED) return;
      run.end();
      scope.after(wait, connect);
      wait = Math.min(MAX_RETRY_MS, wait * 2);
    });
  };
  connect();
  scope.onEnd(() => liveFeed.clear());
  return () => scope.end();
}

export function useLiveFeed(homeId: string | undefined): void {
  useEffect(() => (homeId === undefined ? undefined : followLiveFeed(homeId)), [homeId]);
}

export const useLiveEntities = (): readonly LiveEntity[] =>
  useSyncExternalStore(liveFeed.subscribe, liveFeed.remote);
