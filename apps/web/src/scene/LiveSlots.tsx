import { lazy, Suspense } from 'react';
import type { HomeScene } from '../builder/buildHome';
import { roofIndex, type Visibility } from '../builder/visibility';
import { useLiveEntities } from '../live-feed/feed';
import type { FrameSource } from '../live/live-layer';

const layer = () => import('../live/live-layer');
const LiveMarkers = lazy(async () => ({ default: (await layer()).LiveMarkers }));
const LiveRoster = lazy(async () => ({ default: (await layer()).LiveRoster }));

export function LiveInScene({
  scene,
  visibility,
  frame,
}: {
  scene: Pick<HomeScene, 'levels'>;
  visibility: Visibility | undefined;
  frame: FrameSource;
}) {
  const anyone = useLiveEntities().length > 0;
  if (!anyone) return null;
  const view = {
    levels: scene.levels,
    maxLevelIndex: visibility?.maxLevelIndex ?? roofIndex(scene),
    hiddenLevels: visibility?.hiddenLevels ?? [],
  };
  return (
    <Suspense fallback={null}>
      <LiveMarkers view={view} frame={frame} />
    </Suspense>
  );
}

export function LiveOverlay() {
  const anyone = useLiveEntities().length > 0;
  if (!anyone) return null;
  return (
    <Suspense fallback={null}>
      <LiveRoster />
    </Suspense>
  );
}
