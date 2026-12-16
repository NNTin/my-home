import type { LiveEntity } from '@my-home/shared/live';
import { Html } from '@react-three/drei';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { actorStore } from '../actors/store';
import { forgetLastKnown } from '../api/live';
import { attempt } from '../save';
import { inScope } from '../scope/scope';

const TICK_MS = 30_000;
const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

export const isLastKnown = (quality: LiveEntity['quality']): boolean =>
  quality?.state === 'last-known';

export function age(updatedAt: string, now: number): string {
  const ms = Math.max(0, now - Date.parse(updatedAt));
  if (!(ms >= MINUTE_MS)) return 'just now';
  if (ms < HOUR_MS) return `${Math.floor(ms / MINUTE_MS)} min ago`;
  if (ms < DAY_MS) return `${Math.floor(ms / HOUR_MS)} h ago`;
  const days = Math.floor(ms / DAY_MS);
  return days === 1 ? '1 day ago' : `${days} days ago`;
}

export function useNow(ticking: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(
    () =>
      ticking
        ? inScope((scope) => {
            setNow(Date.now());
            scope.every(TICK_MS, () => setNow(Date.now()));
          })
        : undefined,
    [ticking],
  );
  return now;
}

export function usePetNames(): (entity: Pick<LiveEntity, 'actorId'>) => string | undefined {
  const actors = useSyncExternalStore(actorStore.subscribe, actorStore.actors);
  return ({ actorId }) => actors.find(({ id }) => id === actorId)?.name;
}

export function PetLabel({
  entity,
  name,
  homeId,
  now,
}: {
  entity: LiveEntity;
  name: string | undefined;
  homeId: string | undefined;
  now: number;
}) {
  const resting = isLastKnown(entity.quality);
  if (!resting && name === undefined) return null;
  const seen = `${name === undefined ? 'Seen' : `${name}, seen`} ${age(entity.updatedAt, now)}`;
  return (
    <Html position={[0, 0.9, 0]} center zIndexRange={[5, 3]}>
      <span className="live-last-known" data-entity={entity.entityId}>
        {resting ? seen : name}
        {resting && homeId !== undefined && (
          <button
            type="button"
            onClick={() => void attempt(() => forgetLastKnown(homeId, entity.entityId))}
          >
            Forget
          </button>
        )}
      </span>
    </Html>
  );
}
