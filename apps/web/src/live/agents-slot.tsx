import type { LiveEntity } from '@my-home/shared/live';
import { lazy, Suspense, useMemo, useSyncExternalStore, type ComponentProps } from 'react';
import { loadingGone } from '../loading/loading';
import { liveFeed, useDepartedAgents, useLiveEntities } from '../live-feed/feed';

type Agents = typeof import('../agents/agent-layer');
const LiveAgents = lazy(async () => {
  await loadingGone();
  return { default: (await import('../agents/agent-layer')).LiveAgents };
});

const NO_AGENTS: readonly LiveEntity[] = [];

function useAgents(): readonly LiveEntity[] {
  const entities = useLiveEntities();
  return useMemo(() => {
    const agents = entities.filter(({ category }) => category === 'agent');
    return agents.length ? agents : NO_AGENTS;
  }, [entities]);
}

export function LiveAgentsSlot(
  props: Omit<ComponentProps<Agents['LiveAgents']>, 'entities' | 'departed' | 'snapshot'>,
) {
  const agents = useAgents();
  const departed = useDepartedAgents();
  const snapshot = useSyncExternalStore(liveFeed.subscribe, liveFeed.snapshots);
  if (!agents.length && !departed.length) return null;
  return (
    <Suspense fallback={null}>
      <LiveAgents entities={agents} departed={departed} snapshot={snapshot} {...props} />
    </Suspense>
  );
}
