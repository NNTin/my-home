import { catalog } from '../catalog/catalog';
import { effectiveParams } from '../catalog/effective';
import { statusId, type StatusKind } from '../catalog/status';
import { statusOf } from '../catalog/status-of';
import type { SpotPlacement } from './agent-spots';
import { rotate } from './plan-maths';

export interface PlacedStatus {
  id: string;
  placementId: string;
  element: string;
  kind: StatusKind;
  levelId: string;
  x: number;
  y: number;
  z: number;
  rotationY: number;
  size?: [number, number];
}

export function placementStatus(
  placement: SpotPlacement & { elevation?: number | undefined },
): PlacedStatus[] {
  const type = catalog.get(placement.typeId);
  const status = statusOf[placement.typeId];
  if (!type || !status) return [];
  const { values } = effectiveParams(type, placement.params);
  const base = placement.elevation ?? type.elevation ?? 0;
  return status(values).map((element) => {
    const [x, z] = rotate([element.at[0], element.at[2]], placement.rotationY);
    return {
      id: statusId(placement.id, element.id),
      placementId: placement.id,
      element: element.id,
      kind: element.kind,
      levelId: placement.levelId,
      x: placement.position.x + x,
      y: base + element.at[1],
      z: placement.position.z + z,
      rotationY: placement.rotationY,
      ...(element.size && { size: element.size }),
    };
  });
}
