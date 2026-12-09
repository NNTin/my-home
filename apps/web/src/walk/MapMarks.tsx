import { lazy, Suspense } from 'react';
import { useLiveEntities } from '../live-feed/feed';
import { facing } from './figure';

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

export function MapLive(props: {
  levelId: string;
  groundLevelId: string | undefined;
  metre: number;
}) {
  const anyone = useLiveEntities().length > 0;
  if (!anyone) return null;
  return (
    <Suspense fallback={null}>
      <LazyMapLive {...props} />
    </Suspense>
  );
}
