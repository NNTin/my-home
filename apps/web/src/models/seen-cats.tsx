import { Html } from '@react-three/drei';
import { useEffect, useSyncExternalStore } from 'react';
import type { Actor } from '../actors/actor';
import { actorStore, type Seen } from '../actors/store';
import { age, useNow } from '../live-feed/seen';
import type { Spot } from './walking/walker';
import { useFrameRequest } from '../graphics/frameRequests';

export function useSeenCats() {
  const seen = useSyncExternalStore(actorStore.subscribe, actorStore.seen);
  const now = useNow([...seen.values()].some(({ resting }) => resting));
  return { seen, now };
}

export function useFollowSeen(
  actors: readonly Actor[],
  seen: ReadonlyMap<string, Seen>,
  follow: (id: string, target: Spot | undefined) => void,
) {
  const invalidate = useFrameRequest('seen-cats');
  useEffect(() => {
    for (const { id } of actors) {
      const at = seen.get(id);
      follow(id, at && { x: at.x, y: at.y, z: at.z, levelId: at.levelId });
    }
    invalidate();
  }, [actors, seen, follow, invalidate]);
}

export const seenText = (name: string, seen: Seen, now: number) =>
  seen.resting ? `${name}, seen ${age(seen.updatedAt, now)}` : name;

export function PetLabel({
  actor,
  seen,
  now,
  height,
}: {
  actor: Pick<Actor, 'id' | 'name'>;
  seen: Seen | undefined;
  now: number;
  height: number;
}) {
  if (!seen) return null;
  return (
    <Html position={[0, height + 0.25, 0]} center zIndexRange={[5, 3]}>
      <span className="pet-seen" data-actor={actor.id}>
        {seenText(actor.name, seen, now)}
      </span>
    </Html>
  );
}
