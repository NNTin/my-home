import type {
  LiveLease,
  LivePose,
  LivePublish,
  LiveQuality,
  LiveSource,
} from '@my-home/shared/live';
import { liveApi, type HeldLease, type LiveApi } from '../api/live';
import { attempt } from '../save';
import { createScope } from '../scope/scope';
import { liveFeed } from './feed';

export type ShareState = 'starting' | 'sharing' | 'unavailable';

export interface LiveReading {
  pose: LivePose;
  quality?: LiveQuality;
}

export type WriteKind = 'pose' | 'hide' | 'keepalive';

export interface Sharing {
  homeId: string;
  source: LiveSource;
  read(): LivePose | LiveReading | null;
  onState(state: ShareState): void;
  onWrite?(kind: WriteKind): void;
}

export const TICK_MS = 100;
const RETRY_MS = 5000;

const samePose = (a: LivePose, b: LivePose) =>
  a.position.x === b.position.x &&
  a.position.y === b.position.y &&
  a.position.z === b.position.z &&
  a.yaw === b.yaw &&
  a.levelId === b.levelId;

const same = (a: LiveReading | undefined, b: LiveReading) =>
  a !== undefined &&
  samePose(a.pose, b.pose) &&
  a.quality?.state === b.quality?.state &&
  a.quality?.confidence === b.quality?.confidence;

export const readingOf = (read: LivePose | LiveReading | null): LiveReading | null =>
  read === null ? null : 'pose' in read ? read : { pose: read };

export interface Write {
  kind: WriteKind;
  body: Omit<LivePublish, 'seq'>;
  shown: LiveReading | undefined;
}

export function nextWrite(
  entityId: string,
  shown: LiveReading | undefined,
  reading: LiveReading | null,
  sinceWriteMs: number,
  keepaliveMs: number,
): Write | null {
  if (reading && !same(shown, reading)) {
    const { pose, quality } = reading;
    const entry = { entityId, pose, ...(quality && { quality }) };
    return { kind: 'pose', body: { poses: [entry] }, shown: reading };
  }
  if (!reading && shown)
    return { kind: 'hide', body: { poses: [], hide: [entityId] }, shown: undefined };
  if (sinceWriteMs < keepaliveMs) return null;
  return { kind: 'keepalive', body: { poses: [] }, shown };
}

export function startSharing(
  { homeId, source, read, onState, onWrite }: Sharing,
  api: LiveApi = liveApi,
): () => void {
  const scope = createScope();
  const now = () => Date.now();
  let lease: (LiveLease & HeldLease) | undefined;
  let seq = 0;
  let shown: LiveReading | undefined;
  let fresh = true;
  let sentAt = 0;
  let busy = false;

  const take = async () => {
    busy = true;
    onState('starting');
    const made = await attempt(() =>
      api.lease(homeId, { entities: [{ category: 'person', source }] }),
    );
    busy = false;
    if (scope.ended) {
      if (!made.failure) void attempt(() => api.release(homeId, made.saved));
      return;
    }
    if (made.failure) {
      onState('unavailable');
      scope.after(RETRY_MS, () => void take());
      return;
    }
    lease = made.saved;
    seq = 0;
    shown = undefined;
    fresh = true;
    for (const entityId of lease.entityIds) liveFeed.markOwn(entityId);
    onState('sharing');
  };

  const write = async (held: LiveLease & HeldLease) => {
    const [entityId = ''] = held.entityIds;
    const since = fresh ? held.keepaliveMs : now() - sentAt;
    const next = nextWrite(entityId, shown, readingOf(read()), since, held.keepaliveMs);
    if (!next) return;
    busy = true;
    const result = await attempt(() => api.publish(homeId, held, { seq: ++seq, ...next.body }));
    busy = false;
    if (scope.ended) return;
    if (!result.failure && result.saved.expired) {
      lease = undefined;
      return void take();
    }
    if (!result.failure) {
      sentAt = now();
      fresh = false;
      shown = next.shown;
      onWrite?.(next.kind);
      onState('sharing');
      return;
    }
    if (next.kind !== 'hide') shown = undefined;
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
