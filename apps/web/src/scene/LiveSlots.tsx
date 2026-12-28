import { lazy, Suspense, type ComponentProps } from 'react';
import type { AgentNavInputs } from '../agents/live-agents';
import type { HomeScene } from '../builder/buildHome';
import type { Visibility } from '../builder/visibility';
import { useDoorLayer } from './door-places';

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
}: {
  scene: HomeScene;
  homeId: string | undefined;
  visibility?: Visibility | undefined;
  frame?: Markers['frame'];
  placements?: Markers['placements'];
  agents?: AgentNavInputs | undefined;
  named?: boolean | undefined;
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
      {agents && (
        <LiveAgentsSlot
          inputs={agents}
          scene={scene}
          visibility={visibility}
          frame={frame}
          named={named}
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
  walk: unknown,
) => ({
  homeId: moving?.id,
  placements: moving?.placements,
  agents: moving?.spots,
  named: walk !== undefined,
});

export const LiveOverlay = () => (
  <Suspense fallback={null}>
    <LiveRoster />
    <LiveDoorList />
  </Suspense>
);
