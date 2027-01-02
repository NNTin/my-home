import type { HomeModel } from '@my-home/shared';
import type { EditorItem } from '../editor/item';
import type { EditorContext } from '../editor/operations';
import { lazy, Suspense, type ComponentProps } from 'react';
import { loadingGone } from '../loading/loading';
import type { WalkWorld } from '../walk/world';
import { useFrameControl } from './frameControl';

type Layer = typeof import('../agents/agent-layer');
type LayerProps = ComponentProps<Layer['default']>;
export type AgentStaff = LayerProps['staff'];

const AgentLayer = lazy(async () => {
  await loadingGone();
  return import('../agents/agent-layer');
});

type ViewProps = Omit<LayerProps, 'staff' | 'device'>;

function AgentLayerOnDevice(props: ViewProps & { staff: AgentStaff }) {
  const device = useFrameControl()?.finishes.device;
  return <AgentLayer device={device} {...props} />;
}

export function AgentsInScene({ staff, ...view }: ViewProps & { staff?: AgentStaff | undefined }) {
  if (!staff) return null;
  return (
    <Suspense fallback={null}>
      <AgentLayerOnDevice staff={staff} {...view} />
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
