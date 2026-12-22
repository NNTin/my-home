import type { LivePose } from '@my-home/shared/live';
import { chunkLoaded } from '../published/states';
import { useEffect, useState, type RefObject } from 'react';
import { startSharing, type ShareState } from '../live-feed/publish';
import { whileWalkSharing } from '../live-feed/sharing-ending';

chunkLoaded('live-share');

export { startSharing, TICK_MS, type ShareState, type Sharing } from '../live-feed/publish';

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

export function WalkShare({
  homeId,
  figureRef,
}: {
  homeId: string;
  figureRef: RefObject<Footing>;
}) {
  const [state, setState] = useState<ShareState>();
  useEffect(() => {
    const stop = startSharing({
      homeId,
      source: 'walk',
      read: () => livePoseOf(figureRef.current),
      onState: setState,
    });
    const unregister = whileWalkSharing(stop);
    return () => {
      unregister();
      stop();
      setState(undefined);
    };
  }, [homeId, figureRef]);
  return state === 'unavailable' ? (
    <span className="walk-share-notice" role="status">
      Sharing is not available right now
    </span>
  ) : null;
}
