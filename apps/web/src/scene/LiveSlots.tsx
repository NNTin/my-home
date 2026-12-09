import { lazy, Suspense, type ComponentProps } from 'react';

const layer = () => import('../live/live-layer');
const LiveMarkers = lazy(async () => ({ default: (await layer()).LiveMarkers }));
const LiveRoster = lazy(async () => ({ default: (await layer()).LiveRoster }));

type Markers = ComponentProps<typeof LiveMarkers>;

export const LiveInScene = ({
  scene,
  ...props
}: Omit<Markers, 'levels'> & { scene: { levels: Markers['levels'] } }) => (
  <Suspense fallback={null}>
    <LiveMarkers levels={scene.levels} {...props} />
  </Suspense>
);

export const LiveOverlay = () => (
  <Suspense fallback={null}>
    <LiveRoster />
  </Suspense>
);
