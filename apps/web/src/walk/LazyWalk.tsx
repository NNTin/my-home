import { lazy, Suspense, useState, type ComponentProps } from 'react';
import type { Minimap as EagerMinimap } from './Minimap';
import type { WalkHud as EagerWalkHud } from './WalkHud';

interface WalkHudChunk {
  Minimap: typeof EagerMinimap;
  WalkHud: typeof EagerWalkHud;
}

let loaded: WalkHudChunk | undefined;

export async function loadWalkHud(): Promise<WalkHudChunk> {
  loaded ??= await import('../walk-hud/walk-hud');
  return loaded;
}

const LazyMinimap = lazy(async () => ({ default: (await loadWalkHud()).Minimap }));
const LazyWalkHud = lazy(async () => ({ default: (await loadWalkHud()).WalkHud }));

const useLoadedAtMount = () => useState(() => loaded)[0];

export function Minimap(props: ComponentProps<typeof EagerMinimap>) {
  const chunk = useLoadedAtMount();
  if (chunk) return <chunk.Minimap {...props} />;
  return (
    <Suspense fallback={null}>
      <LazyMinimap {...props} />
    </Suspense>
  );
}

export function WalkHud(props: ComponentProps<typeof EagerWalkHud>) {
  const chunk = useLoadedAtMount();
  if (chunk) return <chunk.WalkHud {...props} />;
  return (
    <Suspense fallback={null}>
      <LazyWalkHud {...props} />
    </Suspense>
  );
}
