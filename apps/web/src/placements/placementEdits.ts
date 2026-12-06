import type {
  CreatePlacementBody,
  Placement,
  PlacementEdit,
  UpdatePlacementBody,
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

export function changedFields(
  server: EditorItem,
  item: EditorItem,
): Omit<UpdatePlacementBody, 'version'> {
  const body: Omit<UpdatePlacementBody, 'version'> = {};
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

export function createBody(
  item: EditorItem,
): CreatePlacementBody & { rotationY: number; params: EditorItem['params'] } {
  return {
    typeId: item.typeId,
    levelId: item.levelId,
    position: item.position,
    rotationY: item.rotationY,
    mounting: mountingOfItem(item),
    elevation: elevationOfItem(item),
    params: item.params,
    ...(item.name !== '' && { name: item.name }),
  };
}

export function proposalEdit(known: ReadonlyMap<string, Known>, op: PendingOp): PlacementEdit[] {
  if (op.op === 'create') return [{ kind: 'create', id: op.id, body: createBody(op.item) }];
  const { id, baseVersion } = op;
  if (op.op === 'delete') return [{ kind: 'remove', id, version: baseVersion }];
  const base = known.get(id);
  return base
    ? [{ kind: 'update', id, body: { ...changedFields(base.item, op.item), version: baseVersion } }]
    : [];
}

export function rebasePlacements(
  placements: Placement[],
  items: readonly EditorItem[],
  edits: PlacementEdit[],
) {
  const saved = new Map(
    placements.filter((row) => !row.removedAt).map((row) => [row.id, toEditorItem(row)]),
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
    const fields: Partial<UpdatePlacementBody> = { ...edit.body };
    delete fields.version;
    delete fields.roomId;
    const changes: Omit<typeof fields, 'roomId'> = fields;
    const params = fields.params ? (draft.get(edit.id)?.params ?? current.params) : current.params;
    saved.set(edit.id, { ...current, ...changes, params });
  }
  return [...saved.values()];
}
