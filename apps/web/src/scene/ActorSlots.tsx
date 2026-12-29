import type { HomeActor } from '@my-home/shared';
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ComponentProps,
} from 'react';
import { createPortal } from 'react-dom';
import { actorStore } from '../actors/store';
import { actorOf, type Actor } from '../actors/actor';
import { publisher } from '../published/states';
import { usePerfShown } from '../quality/perfSwitch';
import { setActorOutlet, useActorOutlet } from './actorOutlet';
import { onCanvas, swallowNextClick } from './canvasEvent';
import { useFrameControl } from './frameControl';

type Layer = typeof import('../models/model-layer');
type Models = ComponentProps<Layer['ActorModels']>;

function ModelsMissing({ onSettled }: Pick<Models, 'onSettled'>) {
  useEffect(() => onSettled('failed'), [onSettled]);
  return null;
}

async function layer(): Promise<Layer | undefined> {
  try {
    return await import('../models/model-layer');
  } catch {
    return undefined;
  }
}

const ActorModels = lazy(async () => ({ default: (await layer())?.ActorModels ?? ModelsMissing }));
const ActorRoster = lazy(async () => ({
  default: (await layer())?.ActorRoster ?? ((_props: { probe?: boolean }) => null),
}));

const NO_ACTORS: readonly Actor[] = [];

interface SlotProps {
  actors?: readonly HomeActor[] | undefined;
  scene: { levels: Models['levels'] };
  visibility?: Models['visibility'];
  world?: Models['world'];
}

export function ActorsInScene(props: SlotProps) {
  const control = useFrameControl();
  const frame = useMemo(
    () =>
      control && {
        setMoving: (source: string, moving: boolean) => control.governor.setMoving(source, moving),
        materialsChanged: () => control.materialsChanged(),
        device: control.finishes.device,
      },
    [control],
  );
  return <ActorsHeld {...props} frame={frame} />;
}

export function ActorsHeld({
  actors: listed,
  scene,
  visibility,
  world,
  frame,
}: SlotProps & { frame: Models['frame'] }) {
  const actors = useMemo(() => listed?.map(actorOf) ?? NO_ACTORS, [listed]);
  const wanted = useMemo(
    () => [...new Set(actors.map(({ model }) => model))].sort().join(' '),
    [actors],
  );
  const [models] = useState(() => publisher('models'));
  useLayoutEffect(() => {
    if (!wanted) return;
    models.set('loading');
    frame?.setMoving('models', true);
    return () => {
      frame?.setMoving('models', false);
      models.clear();
    };
  }, [wanted, frame, models]);
  const settled = useCallback(
    (outcome: 'ready' | 'failed') => {
      models.set(outcome);
      frame?.setMoving('models', false);
    },
    [frame, models],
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
        world={world}
        onCanvas={onCanvas}
        swallowNextClick={swallowNextClick}
        onSettled={settled}
      />
    </Suspense>
  );
}

export const ActorOutlet = () => <div className="actor-outlet" ref={setActorOutlet} />;

export { movingOf } from './AgentSlots';

export function ActorOverlay() {
  const shown = useSyncExternalStore(actorStore.subscribe, actorStore.shown);
  const probe = usePerfShown();
  const outlet = useActorOutlet();
  if (!shown.length) return null;
  const roster = (
    <Suspense fallback={null}>
      <ActorRoster probe={probe} />
    </Suspense>
  );
  return outlet ? createPortal(roster, outlet) : roster;
}
