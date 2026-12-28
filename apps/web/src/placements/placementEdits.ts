import {
  brandTypeId,
  LevelId,
  type TypeId,
  type CreatePlacementBody,
  type Placement,
  type PlacementMounting,
  type UpdatePlacementBody,
} from '@my-home/shared';
import { elevationOfItem, mountingOfItem, type EditorItem } from '../editor/item';

export type PendingOp =
  | { op: 'create'; id: string; item: EditorItem }
  | { op: 'update'; id: string; item: EditorItem; baseVersion: number; restore?: boolean }
  | { op: 'delete'; id: string; baseVersion: number };

export function toEditorItem(p: Placement): EditorItem {
  return {
    id: p.id,
    typeId: p.typeId,
    name: p.name,
    levelId: p.levelId,
    ...(p.roomId !== null && { roomId: p.roomId }),
    position: { x: p.position.x, z: p.position.z },
    rotationY: p.rotationY,
    ...(p.mounting !== 'floor' && { mounting: p.mounting }),
    ...(p.mounting !== 'ceiling' && p.elevation !== 0 && { elevation: p.elevation }),
    params: { ...p.params },
  };
}

export const canonical = (value: unknown): string =>
  JSON.stringify(value, (_, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b)))
      : v,
  );

export interface PlacementChanges {
  name?: string;
  levelId?: string;
  position?: { x: number; z: number };
  rotationY?: number;
  mounting?: PlacementMounting;
  elevation?: number;
  params?: EditorItem['params'];
}

export const mountFields = (
  mounting: PlacementMounting | undefined,
  elevation: number | undefined,
) =>
  mounting === 'ceiling'
    ? { mounting }
    : { ...(mounting && { mounting }), ...(elevation !== undefined && { elevation }) };

export function updateBody(version: number, changes: PlacementChanges): UpdatePlacementBody {
  const { mounting, elevation, levelId, ...rest } = changes;
  return {
    ...rest,
    ...(levelId !== undefined && { levelId: LevelId.parse(levelId) }),
    version,
    ...mountFields(mounting, elevation),
  };
}

export function changedFields(server: EditorItem, item: EditorItem): PlacementChanges {
  const body: PlacementChanges = {};
  if (item.name !== '' && item.name !== server.name) body.name = item.name;
  if (item.levelId !== server.levelId) body.levelId = item.levelId;
  if (item.position.x !== server.position.x || item.position.z !== server.position.z) {
    body.position = { x: item.position.x, z: item.position.z };
  }
  if (item.rotationY !== server.rotationY) body.rotationY = item.rotationY;
  if (mountingOfItem(item) !== mountingOfItem(server)) body.mounting = mountingOfItem(item);
  if (elevationOfItem(item) !== elevationOfItem(server)) body.elevation = elevationOfItem(item);
  if (canonical(item.params) !== canonical(server.params)) body.params = { ...item.params };
  return body;
}

export interface Known {
  item: EditorItem;
  version: number;
  removed: boolean;
}

export function pendingOps(
  known: ReadonlyMap<string, Known>,
  desired: ReadonlyMap<string, EditorItem>,
): PendingOp[] {
  const ops: PendingOp[] = [];
  for (const [id, item] of desired) {
    const k = known.get(id);
    if (!k) ops.push({ op: 'create', id, item });
    else if (k.removed) ops.push({ op: 'update', id, item, baseVersion: k.version, restore: true });
    else if (Object.keys(changedFields(k.item, item)).length > 0) {
      ops.push({ op: 'update', id, item, baseVersion: k.version });
    }
  }
  for (const [id, k] of known) {
    if (!k.removed && !desired.has(id)) ops.push({ op: 'delete', id, baseVersion: k.version });
  }
  return ops;
}

export function createBody(item: EditorItem): CreatePlacementBody & {
  typeId: TypeId;
  levelId: LevelId;
  rotationY: number;
  params: EditorItem['params'];
} {
  return {
    typeId: brandTypeId(item.typeId),
    levelId: LevelId.parse(item.levelId),
    position: item.position,
    rotationY: item.rotationY,
    params: item.params,
    ...(item.name !== '' && { name: item.name }),
    ...mountFields(mountingOfItem(item), elevationOfItem(item)),
  };
}
