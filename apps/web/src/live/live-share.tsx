import type { LiveLease, LivePose, LiveSource } from '@my-home/shared/live';
import { liveApi, type HeldLease, type LiveApi } from '../api/live';
import { chunkLoaded } from '../published/states';
import { attempt } from '../save';
import { useEffect, useState, type RefObject } from 'react';
import { SkButton } from '../hud/SkButton';
import { createScope } from '../scope/scope';
import { liveFeed } from '../live-feed/feed';

chunkLoaded('live-share');

export type ShareState = 'starting' | 'sharing' | 'unavailable';

export interface Sharing {
  homeId: string;
  source: LiveSource;
  read(): LivePose;
  onState(state: ShareState): void;
}

export const TICK_MS = 100;
const RETRY_MS = 5000;

const samePose = (a: LivePose | undefined, b: LivePose) =>
  a !== undefined &&
  a.position.x === b.position.x &&
  a.position.y === b.position.y &&
  a.position.z === b.position.z &&
  a.yaw === b.yaw &&
  a.levelId === b.levelId;

export function startSharing(
  { homeId, source, read, onState }: Sharing,
  api: LiveApi = liveApi,
): () => void {
  const scope = createScope();
  const now = () => Date.now();
  let lease: (LiveLease & HeldLease) | undefined;
  let seq = 0;
  let sent: LivePose | undefined;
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
    sent = undefined;
    for (const entityId of lease.entityIds) liveFeed.markOwn(entityId);
    onState('sharing');
  };

  const write = async (held: LiveLease & HeldLease) => {
    const pose = read();
    const moved = !samePose(sent, pose);
    if (!moved && now() - sentAt < held.keepaliveMs) return;
    const [entityId = ''] = held.entityIds;
    busy = true;
    const body = { seq: ++seq, poses: moved ? [{ entityId, pose }] : [] };
    const result = await attempt(() => api.publish(homeId, held, body));
    busy = false;
    if (scope.ended) return;
    if (!result.failure && result.saved.expired) {
      sent = undefined;
      lease = undefined;
      return void take();
    }
    if (!result.failure) {
      sentAt = now();
      if (moved) sent = pose;
      onState('sharing');
      return;
    }
    sent = undefined;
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

export interface Footing {
  x: number;
  y: number;
  z: number;
  yaw: number;
  levelId?: string | undefined;
}

export const livePoseOf = (at: Footing): LivePose => ({
  position: { x: at.x, y: at.y, z: at.z },
  yaw: at.yaw,
  ...(at.levelId !== undefined && { levelId: at.levelId }),
});

export function ShareButton({
  homeId,
  figureRef,
  tone,
}: {
  homeId: string;
  figureRef: RefObject<Footing>;
  tone?: 'dark' | 'light' | undefined;
}) {
  const [on, setOn] = useState(false);
  const [state, setState] = useState<ShareState>();
  useEffect(() => {
    if (!on) return;
    const stop = startSharing({
      homeId,
      source: 'walk',
      read: () => livePoseOf(figureRef.current),
      onState: setState,
    });
    return () => {
      stop();
      setState(undefined);
    };
  }, [on, homeId, figureRef]);
  return (
    <>
      <SkButton
        size="compact"
        variant="secondary"
        appearance="clear"
        backing
        tone={tone}
        className="walk-share"
        pressed={on}
        onClick={() => setOn(!on)}
      >
        Share position
      </SkButton>
      {on && state === 'unavailable' && (
        <span className="walk-share-notice" role="status">
          Sharing is not available right now
        </span>
      )}
    </>
  );
}
