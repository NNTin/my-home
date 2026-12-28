import { lazy, Suspense, type ComponentProps } from 'react';
import type { Minimap as EagerMinimap } from './Minimap';
import type { WalkHud as EagerWalkHud } from './WalkHud';

const walkHud = () => import('../walk-hud/walk-hud');
const LazyMinimap = lazy(async () => ({ default: (await walkHud()).Minimap }));
const LazyWalkHud = lazy(async () => ({ default: (await walkHud()).WalkHud }));

type MinimapProps = ComponentProps<typeof EagerMinimap>;
type WalkHudProps = ComponentProps<typeof EagerWalkHud>;

export function Minimap(props: MinimapProps) {
  return (
    <Suspense fallback={null}>
      <LazyMinimap {...props} />
    </Suspense>
  );
}

export function WalkHud(props: WalkHudProps) {
  return (
    <Suspense fallback={null}>
      <LazyWalkHud {...props} />
    </Suspense>
  );
}
