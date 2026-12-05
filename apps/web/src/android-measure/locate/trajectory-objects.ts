import {
  catalog,
  effectiveParams,
  footprintsOf,
  transform,
  type SeedPlacement,
} from '@my-home/shared';
import type { LocateMap, Segment } from './map';

type PlacementCue = SeedPlacement & { removedAt?: string | null };
const FIXED_FAMILIES = new Set(['kitchen', 'bath']);
const byId = new Map(catalog.types.map((type) => [type.id, type]));

function objectEdges(placement: PlacementCue, levelId: string): Segment[] {
  const type = byId.get(placement.typeId);
  if (
    !type ||
    placement.levelId !== levelId ||
    placement.removedAt ||
    !FIXED_FAMILIES.has(type.family)
  )
    return [];
  const { values } = effectiveParams(type, placement.params);
  const { x, z } = placement.position;
  return footprintsOf(type, values).flatMap((local) => {
    const footprint = transform(local, [x, z], placement.rotationY);
    return footprint.flatMap(([ax, az], index) => {
      const b = footprint[(index + 1) % footprint.length];
      return b ? [{ ax, az, bx: b[0], bz: b[1], weight: 0.12, featureId: placement.id }] : [];
    });
  });
}

export function withTrajectoryObjects(
  map: LocateMap,
  placements: readonly PlacementCue[],
): LocateMap {
  if (!map.recovery) return map;
  const { levelId } = map.recovery;
  const objects = placements.flatMap((placement) => objectEdges(placement, levelId));
  return { ...map, recovery: { ...map.recovery, objects } };
}
