import {
  brandTypeId,
  catalog,
  ParamValues,
  LevelId,
  PlacementId,
  type TypeId,
  type CreatePlacementBody,
  type Placement,
  type PlacementEdit,
  type PlacementMounting,
  type UpdatePlacementBody,
} from '@my-home/shared';
import { elevationOfItem, mountingOfItem, withMounting, type EditorItem } from '../editor/item';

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

export function proposalEdit(known: ReadonlyMap<string, Known>, op: PendingOp): PlacementEdit[] {
  if (op.op === 'create') return [{ kind: 'create', id: op.id, body: createBody(op.item) }];
  const { baseVersion } = op;
  const id = PlacementId.parse(op.id);
  if (op.op === 'delete') return [{ kind: 'remove', id, version: baseVersion }];
  const base = known.get(id);
  return base
    ? [{ kind: 'update', id, body: updateBody(baseVersion, changedFields(base.item, op.item)) }]
    : [];
}

export function rebasePlacements(
  placements: Placement[],
  items: readonly EditorItem[],
  edits: PlacementEdit[],
) {
  const saved = new Map<string, EditorItem>(
    placements.filter((row) => !row.trash).map((row) => [row.id, toEditorItem(row)]),
  );
  const draft = new Map(items.map((item) => [item.id, item]));
  for (const edit of edits) {
    if (edit.kind === 'remove') {
      saved.delete(edit.id);
      continue;
    }
    if (edit.kind === 'create') {
      const item = draft.get(edit.id);
      if (item) saved.set(edit.id, item);
      continue;
    }
    const current = saved.get(edit.id);
    if (!current)
      throw new Error(
        `The edited item "${edit.id}" was removed elsewhere. Your draft is still open.`,
      );
    const b = edit.body;
    const params = b.params ? (draft.get(edit.id)?.params ?? current.params) : current.params;
    saved.set(edit.id, {
      ...current,
      ...(b.name !== undefined && { name: b.name }),
      ...(b.levelId !== undefined && { levelId: b.levelId }),
      ...(b.position && { position: b.position }),
      ...(b.rotationY !== undefined && { rotationY: b.rotationY }),
      ...(b.mounting !== undefined && { mounting: b.mounting }),
      ...(b.elevation !== undefined && { elevation: b.elevation }),
      params,
    });
  }
  return [...saved.values()];
}

export type ProposedItems = { ok: true; items: EditorItem[] } | { ok: false; problem: string };

function createdItem(id: string, body: CreatePlacementBody, params: ParamValues): EditorItem {
  const item: EditorItem = {
    id,
    typeId: body.typeId,
    name: body.name ?? catalog.get(body.typeId)?.name ?? body.typeId,
    levelId: body.levelId,
    position: { x: body.position.x, z: body.position.z },
    rotationY: body.rotationY ?? 0,
    params,
  };
  return withMounting(item, body.mounting ?? 'floor', body.elevation ?? 0);
}

function updatedItem(
  current: EditorItem,
  body: UpdatePlacementBody,
  params: ParamValues | undefined,
): EditorItem {
  const mounting = body.mounting ?? mountingOfItem(current);
  const elevation = body.elevation ?? (mounting === 'ceiling' ? 0 : elevationOfItem(current));
  const item: EditorItem = {
    ...current,
    ...(body.name !== undefined && { name: body.name }),
    ...(body.levelId !== undefined && { levelId: body.levelId }),
    ...(body.position && { position: { x: body.position.x, z: body.position.z } }),
    ...(body.rotationY !== undefined && { rotationY: body.rotationY }),
    ...(params && { params }),
  };
  return withMounting(item, mounting, elevation);
}

export function proposedItems(
  saved: readonly EditorItem[],
  versions: ReadonlyMap<string, number>,
  edits: readonly PlacementEdit[],
): ProposedItems {
  const items = new Map(saved.map((item) => [item.id, item]));
  for (const edit of edits) {
    const raw = edit.kind === 'remove' ? undefined : edit.body.params;
    const params = raw === undefined ? undefined : ParamValues.safeParse(raw);
    if (params && !params.success)
      return { ok: false, problem: `The settings of "${edit.id}" cannot be shown.` };
    if (edit.kind === 'create') {
      if (items.has(edit.id))
        return { ok: false, problem: `The new item "${edit.id}" already exists.` };
      items.set(edit.id, createdItem(edit.id, edit.body, params?.data ?? {}));
      continue;
    }
    const current = items.get(edit.id);
    const expected = edit.kind === 'remove' ? edit.version : edit.body.version;
    if (!current || versions.get(edit.id) !== expected)
      return {
        ok: false,
        problem: `"${current?.name ?? edit.id}" changed after this proposal was saved. Reject it and propose the furniture again.`,
      };
    if (edit.kind === 'remove') items.delete(edit.id);
    else items.set(edit.id, updatedItem(current, edit.body, params?.data));
  }
  return { ok: true, items: [...items.values()] };
}
