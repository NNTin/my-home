import { lazy, Suspense, type ComponentProps } from 'react';
import type { HomeScene } from '../builder/buildHome';
import type { Visibility } from '../builder/visibility';

const layer = () => import('../live/live-layer');
const LiveMarkers = lazy(async () => ({ default: (await layer()).LiveMarkers }));
const LiveDoors = lazy(async () => ({ default: (await import('./door-layer')).LiveDoors }));
const LiveRoster = lazy(async () => ({ default: (await layer()).LiveRoster }));
const LiveDoorList = lazy(async () => ({ default: (await layer()).LiveDoorList }));

type Markers = ComponentProps<typeof LiveMarkers>;

export const LiveInScene = ({
  scene,
  homeId,
  visibility,
  frame,
}: {
  scene: HomeScene;
  homeId: string | undefined;
  visibility?: Visibility | undefined;
  frame?: Markers['frame'];
}) => (
  <Suspense fallback={null}>
    <LiveMarkers levels={scene.levels} homeId={homeId} visibility={visibility} frame={frame} />
    <LiveDoors homeId={homeId} scene={scene} visibility={visibility} />
  </Suspense>
);

export const LiveOverlay = () => (
  <Suspense fallback={null}>
    <LiveRoster />
    <LiveDoorList />
  </Suspense>
);
