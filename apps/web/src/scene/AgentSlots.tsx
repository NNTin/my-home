import type { HomeActor, SpotPlacement } from '@my-home/shared';
import { lazy, Suspense, type ComponentProps } from 'react';
import type { WalkWorld } from '../walk/world';

type Layer = typeof import('../agents/agent-layer');
type LayerProps = ComponentProps<Layer['default']>;
export type AgentStaff = LayerProps['staff'];

const AgentLayer = lazy(() => import('../agents/agent-layer'));

export function AgentsInScene({
  staff,
  ...view
}: Omit<LayerProps, 'staff'> & { staff?: AgentStaff | undefined }) {
  if (!staff) return null;
  return (
    <Suspense fallback={null}>
      <AgentLayer staff={staff} {...view} />
    </Suspense>
  );
}

export function movingOf(
  model: AgentStaff['model'] & { id: string; actors?: readonly HomeActor[] | undefined },
  placements: readonly (SpotPlacement & { elevation?: number | undefined })[],
  world: WalkWorld | undefined,
) {
  return {
    id: model.id,
    actors: model.actors,
    placements,
    ...(model.agents?.length && { agents: { model, placements } }),
    ...(world && { world }),
  };
}
