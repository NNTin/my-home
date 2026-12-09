import { lazy, Suspense } from 'react';
import type { HomeScene } from '../builder/buildHome';
import { roofIndex, type Visibility } from '../builder/visibility';
import type { FrameSource } from '../live/live-layer';

const layer = () => import('../live/live-layer');
const LiveMarkers = lazy(async () => ({ default: (await layer()).LiveMarkers }));
const LiveRoster = lazy(async () => ({ default: (await layer()).LiveRoster }));

export function LiveInScene({
  homeId,
  scene,
  visibility,
  frame,
}: {
  homeId: string | undefined;
  scene: Pick<HomeScene, 'levels'>;
  visibility: Visibility | undefined;
  frame: FrameSource;
}) {
  if (homeId === undefined) return null;
  const view = {
    levels: scene.levels,
    maxLevelIndex: visibility?.maxLevelIndex ?? roofIndex(scene),
    hiddenLevels: visibility?.hiddenLevels ?? [],
  };
  return (
    <Suspense fallback={null}>
      <LiveMarkers homeId={homeId} view={view} frame={frame} />
    </Suspense>
  );
}

export function LiveOverlay({ homeId }: { homeId: string | undefined }) {
  if (homeId === undefined) return null;
  return (
    <Suspense fallback={null}>
      <LiveRoster />
    </Suspense>
  );
}
