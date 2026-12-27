import { catalog } from '../catalog/catalog';
import { defaultParams, effectiveParams } from '../catalog/effective';
import { furnitureSize } from './fit';
import type { CatalogType } from '../catalog/types';
import type { SpotActivity, SpotPosture } from '../catalog/spots';
import { rotate, type Vec2 } from './plan-maths';

export interface PlacedSpot {
  id: string;
  placementId: string;
  levelId: string;
  x: number;
  z: number;
  yaw: number;
  posture: SpotPosture;
  activity: SpotActivity;
}

export interface SpotPlacement {
  id: string;
  typeId: string;
  levelId: string;
  position: { x: number; z: number };
  rotationY: number;
  params: Record<string, unknown>;
}

export function placementSpots(placement: SpotPlacement): PlacedSpot[] {
  const type = catalog.get(placement.typeId);
  if (!type?.spots) return [];
  const { values } = effectiveParams(type, placement.params);
  return type.spots(values).map((spot, index) => {
    const [x, z] = rotate(spot.at, placement.rotationY);
    const at: Vec2 = [placement.position.x + x, placement.position.z + z];
    return {
      id: `${placement.id}:${index + 1}`,
      placementId: placement.id,
      levelId: placement.levelId,
      x: at[0],
      z: at[1],
      yaw: spot.yaw + placement.rotationY,
      posture: spot.posture,
      activity: spot.activity,
    };
  });
}

export function isSeat(type: CatalogType): boolean {
  if ('seat' in type.params) return true;
  const values = defaultParams(type);
  const { width, depth } = furnitureSize(values);
  return (type.spots?.(values) ?? []).some(
    ({ at: [x, z] }) => Math.abs(x) < width / 2 && Math.abs(z) < depth / 2,
  );
}
