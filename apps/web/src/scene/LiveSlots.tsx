import { lazy, Suspense, type ComponentProps } from 'react';
import type { HomeScene } from '../builder/buildHome';
import type { Visibility } from '../builder/visibility';
import { useDoorLayer } from './door-places';

const layer = () => import('../live/live-layer');
const LiveMarkers = lazy(async () => ({ default: (await layer()).LiveMarkers }));
const LiveDoors = lazy(async () => ({ default: (await layer()).LiveDoors }));
const LiveRoster = lazy(async () => ({ default: (await layer()).LiveRoster }));
const LiveDoorList = lazy(async () => ({ default: (await layer()).LiveDoorList }));

type Markers = ComponentProps<typeof LiveMarkers>;

export function LiveInScene({
  scene,
  homeId,
  visibility,
  frame,
  placements,
}: {
  scene: HomeScene;
  homeId: string | undefined;
  visibility?: Visibility | undefined;
  frame?: Markers['frame'];
  placements?: Markers['placements'];
}) {
  const doors = useDoorLayer(scene, visibility);
  return (
    <Suspense fallback={null}>
      <LiveMarkers
        levels={scene.levels}
        homeId={homeId}
        visibility={visibility}
        frame={frame}
        placements={placements}
      />
      <LiveDoors homeId={homeId} {...doors} />
    </Suspense>
  );
}

export const LiveOverlay = () => (
  <Suspense fallback={null}>
    <LiveRoster />
    <LiveDoorList />
  </Suspense>
);
