import { PlacementState } from '@my-home/shared';
import type { PlacementRow } from './userdata-schema';

export const placementState = (row: PlacementRow) =>
  PlacementState.parse({
    name: row.name,
    params: row.params,
    levelId: row.levelId,
    roomId: row.roomId,
    position: { x: row.x, z: row.z },
    rotationY: row.rotationY,
    mounting: row.mounting,
    elevation: row.elevation,
    removed: row.removedAt !== null,
  });
