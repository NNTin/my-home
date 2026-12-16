import type { HomeActor } from '@my-home/shared';
import { lazy, Suspense, useEffect, useMemo } from 'react';
import { actorOf, type Actor } from '../../actors/actor';
import { actorStore } from '../../actors/store';
import { followLiveFeed } from '../../live/follow';
import { useSeenInStore } from '../../live/seen-cats';

const ActorModels = lazy(async () => ({
  default: (await import('../../models/model-layer')).ActorModels,
}));

const NONE: readonly Actor[] = [];
const never = () => false;
const nothing = () => {};

export interface ArCatsProps {
  homeId: string;
  actors: readonly HomeActor[];
  levels: readonly { id: string; index: number; elevation: number }[];
}

export function ArCats({ homeId, actors, levels }: ArCatsProps) {
  useEffect(() => followLiveFeed(homeId), [homeId]);
  const ids = useMemo(() => actors.map(({ id }) => id), [actors]);
  const seen = useSeenInStore(ids);
  const seenIds = [...seen.keys()].sort().join(' ');
  const shown = useMemo(() => {
    const wanted = seenIds.split(' ');
    const found = actors.filter(({ id }) => wanted.includes(id)).map(actorOf);
    return found.length ? found : NONE;
  }, [actors, seenIds]);
  useEffect(() => {
    actorStore.setActors(shown);
    return () => actorStore.setActors(NONE);
  }, [shown]);
  if (!shown.length) return null;
  return (
    <Suspense fallback={null}>
      <ActorModels
        actors={shown}
        levels={levels}
        labels={false}
        onCanvas={never}
        swallowNextClick={nothing}
        onSettled={nothing}
      />
    </Suspense>
  );
}
