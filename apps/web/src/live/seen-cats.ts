import type { LiveEntity } from '@my-home/shared/live';
import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { actorStore, type Seen } from '../actors/store';
import { useLiveEntities } from '../live-feed/feed';
import { isLastKnown } from '../live-feed/seen';

const seenOrder = (entity: LiveEntity) =>
  [isLastKnown(entity.quality) ? 0 : 1, Date.parse(entity.updatedAt)] as const;

export function seenCats(
  entities: readonly LiveEntity[],
  actorIds: readonly string[],
): ReadonlyMap<string, Seen> {
  const best = new Map<string, LiveEntity>();
  for (const entity of entities) {
    const { category, actorId } = entity;
    if (category !== 'pet' || actorId === undefined || !actorIds.includes(actorId)) continue;
    const before = best.get(actorId);
    const [live, at] = seenOrder(entity);
    const [liveBefore, atBefore] = before ? seenOrder(before) : [-1, -Infinity];
    if (live > liveBefore || (live === liveBefore && at >= atBefore)) best.set(actorId, entity);
  }
  return new Map(
    [...best].map(([id, { pose, quality, updatedAt }]) => [
      id,
      {
        x: pose.position.x,
        y: pose.position.y,
        z: pose.position.z,
        levelId: pose.levelId,
        updatedAt,
        resting: isLastKnown(quality),
      },
    ]),
  );
}

export function useSeenInStore(actorIds?: readonly string[]): ReadonlyMap<string, Seen> {
  const entities = useLiveEntities();
  const actors = useSyncExternalStore(actorStore.subscribe, actorStore.actors);
  const ids = useMemo(() => actorIds ?? actors.map(({ id }) => id), [actorIds, actors]);
  const seen = useMemo(() => seenCats(entities, ids), [entities, ids]);
  useEffect(() => actorStore.see(seen), [seen]);
  useEffect(() => () => actorStore.see(new Map()), []);
  return seen;
}
