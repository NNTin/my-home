import type { LivePose } from '@my-home/shared/live';
import { chunkLoaded } from '../published/states';
import { useEffect, useState, type RefObject } from 'react';
import { SkButton } from '../hud/SkButton';
import { startSharing, type ShareState } from '../live-feed/publish';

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
