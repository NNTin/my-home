import type { HomeActor } from '@my-home/shared';
import {
  lazy,
  Suspense,
  useEffect,
  useMemo,
  useSyncExternalStore,
  type ComponentProps,
} from 'react';
import { actorStore } from '../actors/store';
import { actorOf, type Actor } from '../actors/stroll';
import { onCanvas } from './canvasEvent';
import { useFrameControl } from './frameControl';

const layer = () => import('../models/model-layer');
const ActorModels = lazy(async () => ({ default: (await layer()).ActorModels }));
const ActorRoster = lazy(async () => ({ default: (await layer()).ActorRoster }));

type Models = ComponentProps<typeof ActorModels>;

const NO_ACTORS: readonly Actor[] = [];

export function ActorsInScene({
  actors: listed,
  scene,
  visibility,
}: {
  actors?: readonly HomeActor[] | undefined;
  scene: { levels: Models['levels'] };
  visibility?: Models['visibility'];
}) {
  const actors = useMemo(() => listed?.map(actorOf) ?? NO_ACTORS, [listed]);
  const control = useFrameControl();
  const frame = useMemo(
    () =>
      control && {
        setMoving: (source: string, moving: boolean) => control.governor.setMoving(source, moving),
        materialsChanged: () => control.materialsChanged(),
      },
    [control],
  );
  useEffect(() => {
    actorStore.setActors(actors);
    return () => actorStore.setActors(NO_ACTORS);
  }, [actors]);
  if (!actors.length) return null;
  return (
    <Suspense fallback={null}>
      <ActorModels
        actors={actors}
        levels={scene.levels}
        visibility={visibility}
        frame={frame}
        onCanvas={onCanvas}
      />
    </Suspense>
  );
}

export function ActorOverlay() {
  const shown = useSyncExternalStore(actorStore.subscribe, actorStore.shown);
  if (!shown.length) return null;
  return (
    <Suspense fallback={null}>
      <ActorRoster />
    </Suspense>
  );
}
