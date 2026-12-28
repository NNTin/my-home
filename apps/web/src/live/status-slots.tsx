import { lazy, Suspense, type ComponentProps } from 'react';
import { loadingGone } from '../loading/loading';
import { useLiveStatus } from './status-store';

const statusChunk = async () => {
  await loadingGone();
  return import('./live-status');
};
const StatusLights = lazy(async () => ({ default: (await statusChunk()).LiveStatusLights }));
const StatusList = lazy(async () => ({ default: (await statusChunk()).LiveStatusList }));

type Lights = ComponentProps<typeof StatusLights>;
export type StatusPlacements = Lights['placements'];

export function StatusLightsSlot(props: Lights) {
  const lit = useLiveStatus().length > 0;
  return lit ? (
    <Suspense fallback={null}>
      <StatusLights {...props} />
    </Suspense>
  ) : null;
}

export function StatusListSlot() {
  const lit = useLiveStatus().length > 0;
  return lit ? (
    <Suspense fallback={null}>
      <StatusList />
    </Suspense>
  ) : null;
}
