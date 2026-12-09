import { useLiveEntities } from '../live-feed/feed';
import { colourOf } from '../live-feed/glide';
import { facing } from './figure';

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

export function MapLive({
  levelId,
  groundLevelId,
  metre,
}: {
  levelId: string;
  groundLevelId: string | undefined;
  metre: number;
}) {
  const entities = useLiveEntities();
  return entities
    .filter(({ pose }) => (pose.levelId ?? groundLevelId) === levelId)
    .map(({ entityId, pose }) => {
      const { x, z } = pose.position;
      const colour = colourOf(entityId);
      return (
        <g key={entityId} className="map-live" data-entity={entityId} style={{ fill: colour }}>
          {pose.yaw !== undefined && <path d={cone({ x, z, yaw: pose.yaw }, 1.2)} opacity={0.5} />}
          <circle cx={x} cy={z} r={3 * metre} />
        </g>
      );
    });
}
