import type { HomeActor, SpotPlacement } from '@my-home/shared';
import { lazy, Suspense, type ComponentProps } from 'react';
import type { WalkWorld } from '../walk/world';

type Layer = typeof import('../agents/agent-layer');
type LayerProps = ComponentProps<Layer['AgentLayer']>;
export type AgentStaff = LayerProps['staff'];

const AgentLayer = lazy(async () => ({
  default: (await import('../agents/agent-layer')).AgentLayer,
}));

export function AgentsInScene({
  staff,
  ...view
}: Omit<LayerProps, 'staff'> & { staff?: AgentStaff | undefined }) {
  if (!staff?.model.agents?.length) return null;
  return (
    <Suspense fallback={null}>
      <AgentLayer staff={staff} {...view} />
    </Suspense>
  );
}

export function movingOf(
  model: AgentStaff['model'] & { id: string; actors?: readonly HomeActor[] | undefined },
  placements: readonly SpotPlacement[],
  world: WalkWorld | undefined,
) {
  return {
    id: model.id,
    actors: model.actors,
    ...(model.agents?.length && { agents: { model, placements } }),
    ...(world && { world }),
  };
}
