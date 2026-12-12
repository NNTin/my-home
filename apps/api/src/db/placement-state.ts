import { PlacementState, type Placement } from '@my-home/shared';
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

export const placementOf =
  (retentionMs: number) =>
  (row: PlacementRow): Placement => ({
    id: row.id,
    homeId: row.homeId,
    typeId: row.typeId,
    name: row.name,
    levelId: row.levelId,
    roomId: row.roomId,
    position: { x: row.x, z: row.z },
    rotationY: row.rotationY,
    mounting: row.mounting,
    elevation: row.elevation,
    params: row.params,
    version: row.version,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    trash: row.removedAt && {
      removedAt: row.removedAt.toISOString(),
      purgeAt: new Date(row.removedAt.getTime() + retentionMs).toISOString(),
    },
  });
