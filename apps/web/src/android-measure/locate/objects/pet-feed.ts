import type { LiveLease, LivePublish } from '@my-home/shared/live';
import { liveApi, type HeldLease, type LiveApi } from '../../../api/live';
import {
  afterFailure,
  nextWrite,
  NOTHING_SENT,
  TICK_MS,
  type LiveReading,
  type Sent,
  type ShareState,
  type WriteKind,
} from '../../../live-feed/publish';
import { attempt } from '../../../save';
import { createScope } from '../../../scope/scope';
import { PERSON_SLOTS, PET_SLOTS } from './slots';

const RETRY_MS = 5000;

export interface PetFeed {
  homeId: string;
  category?: 'pet' | 'person';
  read(): readonly (LiveReading | null)[];
  onState(state: ShareState): void;
  onWrite?(kind: WriteKind, entities: number): void;
}

export interface Writes {
  kind: WriteKind;
  body: Omit<LivePublish, 'seq'>;
  sent: Sent[];
  entities: number;
}

export function nextWrites(
  entityIds: readonly string[],
  sent: readonly Sent[],
  readings: readonly (LiveReading | null)[],
  sinceWriteMs: number,
  keepaliveMs: number,
): Writes | null {
  const poses: LivePublish['poses'] = [];
  const hide: string[] = [];
  const after = entityIds.map((entityId, slot) => {
    const before = sent[slot] ?? NOTHING_SENT;
    const write = nextWrite(entityId, before, readings[slot] ?? null, 0, Infinity);
    if (!write) return before;
    poses.push(...write.body.poses);
    hide.push(...(write.body.hide ?? []));
    return write.sent;
  });
  const entities = poses.length + hide.length;
  if (entities === 0)
    return sinceWriteMs < keepaliveMs
      ? null
      : { kind: 'keepalive', body: { poses: [] }, sent: after, entities };
  const body = { poses, ...(hide.length > 0 && { hide }) };
  return { kind: poses.length > 0 ? 'pose' : 'hide', body, sent: after, entities };
}

export function startPetFeed(
  { homeId, category = 'pet', read, onState, onWrite }: PetFeed,
  api: LiveApi = liveApi,
): () => void {
  const scope = createScope();
  const now = () => Date.now();
  let lease: (LiveLease & HeldLease) | undefined;
  let seq = 0;
  let sent: Sent[] = [];
  let sentAt = 0;
  let busy = false;

  const take = async () => {
    busy = true;
    onState('starting');
    const asked = now();
    const entities = Array.from({ length: category === 'pet' ? PET_SLOTS : PERSON_SLOTS }, () => ({
      category,
      source: 'camera-track' as const,
    }));
    const made = await attempt(() => api.lease(homeId, { entities }));
    busy = false;
    if (scope.ended) {
      if (!made.failure) void attempt(() => api.release(homeId, made.saved));
      return;
    }
    if (made.failure) {
      onState('unavailable');
      scope.after(made.failure.kind === 'offline' ? TICK_MS : RETRY_MS, () => void take());
      return;
    }
    lease = made.saved;
    seq = 0;
    sent = [];
    sentAt = asked;
    onState('sharing');
  };

  const write = async (held: LiveLease & HeldLease) => {
    if (now() - sentAt >= held.expiryMs) {
      lease = undefined;
      void attempt(() => api.release(homeId, held));
      return void take();
    }
    const next = nextWrites(held.entityIds, sent, read(), now() - sentAt, held.keepaliveMs);
    if (!next) return;
    busy = true;
    const asked = now();
    const result = await attempt(() => api.publish(homeId, held, { seq: ++seq, ...next.body }));
    busy = false;
    if (scope.ended) return;
    if (!result.failure && result.saved.outcome === 'expired') {
      lease = undefined;
      return void take();
    }
    if (!result.failure) {
      sentAt = asked;
      sent = next.sent;
      onWrite?.(next.kind, next.entities);
      onState('sharing');
      return;
    }
    sent = held.entityIds.map((_, slot) => {
      const before = sent[slot] ?? NOTHING_SENT;
      return next.sent[slot] === before ? before : afterFailure(next.kind, before);
    });
    if (result.failure.kind === 'gone') {
      lease = undefined;
      return void take();
    }
    onState('unavailable');
  };

  scope.every(TICK_MS, () => {
    if (busy || scope.ended) return;
    if (lease) void write(lease);
  });
  void take();

  return () => {
    const held = lease;
    scope.end();
    lease = undefined;
    if (!held) return;
    void attempt(() => api.release(homeId, held));
  };
}
