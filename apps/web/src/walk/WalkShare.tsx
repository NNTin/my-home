import type { LivePose } from '@my-home/shared/live';
import { useEffect, useState, type RefObject } from 'react';
import { SkButton } from '../hud/SkButton';
import { inScope } from '../scope/scope';
import type { ShareState } from '../live/live-share';
import type { Figure } from './figure';

export const livePoseOf = (figure: Figure): LivePose => ({
  position: { x: figure.x, y: figure.y, z: figure.z },
  yaw: figure.yaw,
  ...(figure.levelId !== undefined && { levelId: figure.levelId }),
});

export function WalkShare({
  homeId,
  figureRef,
  tone,
}: {
  homeId: string;
  figureRef: RefObject<Figure>;
  tone?: 'dark' | 'light' | undefined;
}) {
  const [on, setOn] = useState(false);
  const [state, setState] = useState<ShareState>();
  useEffect(() => {
    if (!on) return;
    return inScope(async (scope) => {
      const { startSharing } = await import('../live/live-share');
      if (scope.ended) return;
      scope.onEnd(
        startSharing({
          homeId,
          source: 'walk',
          read: () => livePoseOf(figureRef.current),
          onState: setState,
        }),
      );
      scope.onEnd(() => setState(undefined));
    });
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
