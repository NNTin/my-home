import { lazy, Suspense, type ComponentProps, type RefObject } from 'react';
import type { AgentNavInputs, Walker } from '../agents/live-agents';
import type { HomeScene } from '../builder/buildHome';
import type { Visibility } from '../builder/visibility';
import { useDoorLayer } from './door-places';
import { useFrameControl } from './frameControl';

const layer = () => import('../live/live-layer');
const LiveMarkers = lazy(async () => ({ default: (await layer()).LiveMarkers }));
const LiveAgentsSlot = lazy(async () => ({ default: (await layer()).LiveAgentsSlot }));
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
  agents,
  named = false,
  walker,
}: {
  scene: HomeScene;
  homeId: string | undefined;
  visibility?: Visibility | undefined;
  frame?: Markers['frame'];
  placements?: Markers['placements'];
  agents?: AgentNavInputs | undefined;
  named?: boolean | undefined;
  walker?: Walker | undefined;
}) {
  const doors = useDoorLayer(scene, visibility);
  const device = useFrameControl()?.finishes.device;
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
      {agents && (
        <LiveAgentsSlot
          inputs={agents}
          scene={scene}
          visibility={visibility}
          frame={frame}
          named={named}
          walker={walker}
          device={device}
        />
      )}
    </Suspense>
  );
}

export const liveOf = (
  moving:
    | {
        id: string;
        placements?: Markers['placements'] | undefined;
        spots?: AgentNavInputs | undefined;
      }
    | undefined,
  walk: { figure: RefObject<{ levelId?: string | undefined }> } | undefined,
) => ({
  homeId: moving?.id,
  placements: moving?.placements,
  agents: moving?.spots,
  named: walk !== undefined,
  walker: walk?.figure,
});

export const LiveOverlay = () => (
  <Suspense fallback={null}>
    <LiveRoster />
    <LiveDoorList />
  </Suspense>
);
