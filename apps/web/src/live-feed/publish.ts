import type { ActorId } from '@my-home/shared';
import type {
  LiveLease,
  LivePose,
  LivePublish,
  LiveQuality,
  LiveSource,
} from '@my-home/shared/live';
import { liveApi, type HeldLease, type LiveApi } from '../api/live';
import { attempt } from '../save';
import { publisher } from '../published/states';
import { createScope } from '../scope/scope';
import { liveFeed } from './feed';

export type ShareState = 'starting' | 'sharing' | 'unavailable';

export interface LiveReading {
  pose: LivePose;
  quality?: LiveQuality;
  actorId?: ActorId;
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
  a.levelId === b.levelId &&
  a.device?.height === b.device?.height &&
  a.device?.pitch === b.device?.pitch &&
  a.device?.roll === b.device?.roll;

const same = (a: LiveReading | undefined, b: LiveReading) =>
  a !== undefined &&
  samePose(a.pose, b.pose) &&
  a.actorId === b.actorId &&
  a.quality?.state === b.quality?.state &&
  a.quality?.confidence === b.quality?.confidence;

export const readingOf = (read: LivePose | LiveReading | null): LiveReading | null =>
  read === null ? null : 'pose' in read ? read : { pose: read };

export interface Sent {
  reading: LiveReading | undefined;
  visible: boolean;
}

export const NOTHING_SENT: Sent = { reading: undefined, visible: false };

export interface Write {
  kind: WriteKind;
  body: Omit<LivePublish, 'seq'>;
  sent: Sent;
}

export function nextWrite(
  entityId: string,
  sent: Sent,
  reading: LiveReading | null,
  sinceWriteMs: number,
  keepaliveMs: number,
): Write | null {
  if (reading && !same(sent.reading, reading)) {
    const { pose, quality, actorId } = reading;
    const entry = {
      entityId,
      pose,
      ...(quality && { quality }),
      ...(actorId !== undefined && { actorId }),
    };
    return { kind: 'pose', body: { poses: [entry] }, sent: { reading, visible: true } };
  }
  if (!reading && sent.visible)
    return { kind: 'hide', body: { poses: [], hide: [entityId] }, sent: NOTHING_SENT };
  if (sinceWriteMs < keepaliveMs) return null;
  return { kind: 'keepalive', body: { poses: [] }, sent };
}

export const afterFailure = (kind: WriteKind, sent: Sent): Sent => ({
  reading: undefined,
  visible: sent.visible || kind === 'pose',
});

export function startSharing(
  { homeId, source, read, onState: tell, onWrite }: Sharing,
  api: LiveApi = liveApi,
): () => void {
  const scope = createScope();
  const shared = publisher('share');
  scope.onEnd(() => shared.clear());
  const onState = (state: ShareState) => {
    shared.set(state);
    tell(state);
  };
  const now = () => Date.now();
  let lease: (LiveLease & HeldLease) | undefined;
  let seq = 0;
  let sent = NOTHING_SENT;
  let fresh = true;
  let sentAt = 0;
  let busy = false;

  const take = async () => {
    busy = true;
    onState('starting');
    const reading = readingOf(read());
    const asked = now();
    const claimed = liveFeed.leasing();
    const made = await attempt(() =>
      api.lease(homeId, { entities: [{ category: 'person', source, ...reading }] }),
    );
    claimed(made.failure ? [] : made.saved.entityIds);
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
    sent = reading ? { reading, visible: true } : NOTHING_SENT;
    fresh = !reading;
    sentAt = asked;
    if (reading) onWrite?.('pose');
    onState('sharing');
  };

  const write = async (held: LiveLease & HeldLease) => {
    if (now() - sentAt >= held.expiryMs) {
      lease = undefined;
      void attempt(() => api.release(homeId, held));
      return void take();
    }
    const [entityId = ''] = held.entityIds;
    const since = fresh ? held.keepaliveMs : now() - sentAt;
    const next = nextWrite(entityId, sent, readingOf(read()), since, held.keepaliveMs);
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
      fresh = false;
      sent = next.sent;
      onWrite?.(next.kind);
      onState('sharing');
      return;
    }
    sent = afterFailure(next.kind, sent);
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
