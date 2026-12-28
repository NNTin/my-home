import type { HomeModel } from '@my-home/shared';
import type { EditorItem } from '../editor/item';
import type { EditorContext } from '../editor/operations';
import { lazy, Suspense, type ComponentProps } from 'react';
import { loadingGone } from '../loading/loading';
import type { WalkWorld } from '../walk/world';

type Layer = typeof import('../agents/agent-layer');
type LayerProps = ComponentProps<Layer['default']>;
export type AgentStaff = LayerProps['staff'];

const AgentLayer = lazy(async () => {
  await loadingGone();
  return import('../agents/agent-layer');
});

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
  model: HomeModel,
  placements: readonly EditorItem[],
  world: WalkWorld | undefined,
  ctx?: EditorContext,
) {
  return {
    id: model.id,
    actors: model.actors,
    placements,
    ...(model.agents?.length && { agents: { model, placements } }),
    ...(ctx && { spots: { model, ctx, items: placements } }),
    ...(world && { world }),
  };
}
