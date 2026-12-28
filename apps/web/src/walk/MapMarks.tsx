import { lazy, Suspense, useSyncExternalStore } from 'react';
import { actorStore } from '../actors/store';
import type { DoorSwing } from '@my-home/shared';
import { age, useNow } from '../live-feed/seen';
import { facing } from './figure';
import type { MinimapLevel } from './minimap';

const LazyMapLive = lazy(async () => ({ default: (await import('../live/live-layer')).MapLive }));

interface Facing {
  x: number;
  z: number;
  yaw: number;
}

export function cone(at: Facing, length: number): string {
  const side = (turn: number) => {
    const [dx, dz] = facing(at.yaw + turn);
    return `${(at.x + dx * length).toFixed(2)} ${(at.z + dz * length).toFixed(2)}`;
  };
  return `M${at.x.toFixed(2)} ${at.z.toFixed(2)}L${side(0.5)}L${side(-0.5)}Z`;
}

export function MapPhotos({
  photos,
}: {
  photos: readonly { id: string; x: number; z: number; yaw?: number }[];
}) {
  return photos.map((p) => (
    <g key={p.id} className="map-photo" data-photo={p.id}>
      <path d={cone({ x: p.x, z: p.z, yaw: p.yaw ?? 0 }, 0.9)} />
      <circle cx={p.x} cy={p.z} r={0.15} />
    </g>
  ));
}

export function MapRequests({
  requests,
  metre,
}: {
  requests: readonly {
    id: string;
    x: number;
    z: number;
    yaw?: number | undefined;
    active?: boolean;
  }[];
  metre: number;
}) {
  return requests.map((r) => (
    <g
      key={r.id}
      className={r.active ? 'map-request active' : 'map-request'}
      data-request={r.id}
      transform={`translate(${r.x.toFixed(2)} ${r.z.toFixed(2)}) rotate(${(((r.yaw ?? 0) * -180) / Math.PI).toFixed(1)}) scale(${metre.toFixed(4)})`}
    >
      {r.yaw !== undefined && <path className="map-request-view" d="M0 -2L-6 -11L6 -11Z" />}
      <rect x={-3.6} y={-2.4} width={7.2} height={4.8} rx={0.8} />
      <circle r={1.5} />
    </g>
  ));
}

const PAW = 'M0 3.2C-2.6 3.2-3.6 1.6-2.6 0.2C-1.7-1.1 1.7-1.1 2.6 0.2C3.6 1.6 2.6 3.2 0 3.2Z';
const TOES: readonly (readonly [number, number])[] = [
  [-3.1, -1.6],
  [-1.1, -3.1],
  [1.1, -3.1],
  [3.1, -1.6],
];

function MapPets({
  levelId,
  metre,
  rotation,
}: {
  levelId: string;
  metre: number;
  rotation: number;
}) {
  const shown = useSyncExternalStore(actorStore.subscribe, actorStore.shown);
  const seen = useSyncExternalStore(actorStore.subscribe, actorStore.seen);
  const now = useNow([...seen.values()].some(({ resting }) => resting));
  return shown
    .filter((actor) => actor.levelId === levelId)
    .map(({ id, name, x, z, state }) => {
      const seenAt = seen.get(id);
      return (
        <g
          key={id}
          className="map-pet"
          data-actor={id}
          data-state={state}
          data-x={x.toFixed(2)}
          data-z={z.toFixed(2)}
          transform={`translate(${x.toFixed(3)} ${z.toFixed(3)}) rotate(${(-rotation).toFixed(2)}) scale(${metre})`}
        >
          <title>{name}</title>
          <path d={PAW} />
          {TOES.map(([cx, cy]) => (
            <circle key={cx} cx={cx} cy={cy} r={1.05} />
          ))}
          {seenAt && (
            <text x={5} y={2} fontSize={7} data-age>
              {seenAt.resting ? `${name}, ${age(seenAt.updatedAt, now)}` : name}
            </text>
          )}
        </g>
      );
    });
}

function MapLive(props: {
  levelId: string;
  groundLevelId: string | undefined;
  metre: number;
  swings: readonly DoorSwing[];
  turn: number;
}) {
  return (
    <Suspense fallback={null}>
      <LazyMapLive {...props} />
    </Suspense>
  );
}

export function MapMoving({
  level,
  ground,
  metre,
  turn,
}: {
  level: Pick<MinimapLevel, 'levelId' | 'swings'>;
  ground: string | undefined;
  metre: number;
  turn: number;
}) {
  const { levelId, swings } = level;
  return (
    <>
      <MapLive levelId={levelId} groundLevelId={ground} metre={metre} swings={swings} turn={turn} />
      <MapPets levelId={levelId} metre={metre} rotation={turn} />
    </>
  );
}
