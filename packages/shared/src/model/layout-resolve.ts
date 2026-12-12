import type { HomeModel, Opening, Polygon, Room } from './home-model';
import { axesOf, dimensionOf, onWall, vec, type Provenance } from './layout-geometry';
import { checkLayout } from './layout-invariants';
import { mergeRooms, splitRoom } from './layout-split-merge';
import {
  fixedWallMessage,
  moveWallLine,
  refuse,
  touch,
  type LayoutDraft,
} from './layout-move-wall';
import type {
  AddOpening,
  LayoutConsequence,
  LayoutOperation,
  LayoutOperationIssue,
  MoveOpening,
  MoveRoomEdge,
  SetOpening,
  SetWallThickness,
} from './layout-operations';
import { add, pointInPolygon, scale, sub } from './plan-maths';
import type { z } from 'zod';

export type LayoutResolution =
  | { ok: true; after: HomeModel; consequences: LayoutConsequence[]; affected: string[] }
  | { ok: false; issues: LayoutOperationIssue[] };

const provenanceOf = (op: {
  source?: Provenance['source'] | undefined;
  note?: string | undefined;
}): Provenance => ({
  source: op.source ?? 'measured',
  note: op.note,
});

function wallFor(draft: LayoutDraft, index: number, wallId: string) {
  const wall = draft.model.walls.find(({ id }) => id === wallId);
  if (!wall) refuse(draft, index, wallId, `Unknown wall "${wallId}"`);
  return wall;
}

function openingFor(draft: LayoutDraft, index: number, openingId: string) {
  const opening = draft.model.openings.find(({ id }) => id === openingId);
  if (!opening) refuse(draft, index, openingId, `Unknown opening "${openingId}"`);
  return opening;
}

function replaceOpening(draft: LayoutDraft, index: number, next: Opening) {
  draft.model.openings = draft.model.openings.map((o) => (o.id === next.id ? next : o));
  touch(draft, index, next.id);
}

function setWallThickness(draft: LayoutDraft, op: z.infer<typeof SetWallThickness>, index: number) {
  const wall = wallFor(draft, index, op.wallId);
  if (!wall) return;
  if (wall.kind === 'exterior') return refuse(draft, index, wall.id, fixedWallMessage(wall));
  const next = { ...wall, thickness: dimensionOf(op.thickness, provenanceOf(op)) };
  draft.model.walls = draft.model.walls.map((w) => (w.id === wall.id ? next : w));
  touch(draft, index, wall.id);
}

function borderSide(room: Room, wall: Parameters<typeof onWall>[1]) {
  const points = room.outline.map(vec);
  const { normal } = axesOf(wall);
  for (const [i, a] of points.entries()) {
    const b = points[(i + 1) % points.length] ?? a;
    if (!onWall(a, wall, 0.3) || !onWall(b, wall, 0.3)) continue;
    const middle = scale(add(a, b), 0.5);
    if (pointInPolygon(add(middle, scale(normal, 0.05)), points)) return 1;
    if (pointInPolygon(sub(middle, scale(normal, 0.05)), points)) return -1;
  }
  return undefined;
}

function moveRoomEdge(draft: LayoutDraft, op: z.infer<typeof MoveRoomEdge>, index: number) {
  const room = draft.model.rooms.find(({ id }) => id === op.roomId);
  if (!room) return refuse(draft, index, op.roomId, `Unknown room "${op.roomId}"`);
  const wall = wallFor(draft, index, op.wallId);
  if (!wall) return;
  const side = wall.levelId === room.levelId ? borderSide(room, wall) : undefined;
  if (side === undefined)
    return refuse(
      draft,
      index,
      wall.id,
      `Wall "${wall.id}" is not on an edge of room "${room.id}"`,
    );
  moveWallLine(draft, wall, -side * op.by, index, provenanceOf(op));
}

function setOpening(draft: LayoutDraft, op: z.infer<typeof SetOpening>, index: number) {
  const opening = openingFor(draft, index, op.openingId);
  if (!opening) return;
  const provenance = provenanceOf(op);
  const grown = (op.width ?? opening.width.value) - opening.width.value;
  const shift = op.anchor === 'centre' ? grown / 2 : op.anchor === 'end' ? grown : 0;
  const offset = op.offset ?? opening.offset.value - shift;
  const value = (next: number | undefined, current: Opening['width']) =>
    next === undefined || Math.abs(next - current.value) < 0.0005
      ? current
      : dimensionOf(next, provenance);
  replaceOpening(draft, index, {
    ...opening,
    offset: value(offset, opening.offset),
    width: value(op.width, opening.width),
    height: value(op.height, opening.height),
    sill: value(op.sill, opening.sill),
  });
}

function moveOpening(draft: LayoutDraft, op: z.infer<typeof MoveOpening>, index: number) {
  const opening = openingFor(draft, index, op.openingId);
  const wall = wallFor(draft, index, op.toWallId);
  if (!opening || !wall) return;
  const host = draft.model.walls.find(({ id }) => id === opening.wallId);
  if (host && host.levelId !== wall.levelId)
    return refuse(draft, index, opening.id, `Wall "${wall.id}" is on another floor`);
  replaceOpening(draft, index, {
    ...opening,
    wallId: wall.id,
    offset: dimensionOf(op.offset, provenanceOf(op)),
  });
}

function addOpening(draft: LayoutDraft, op: z.infer<typeof AddOpening>, index: number) {
  if (draft.model.openings.some(({ id }) => id === op.id))
    return refuse(draft, index, op.id, `Opening "${op.id}" already exists`);
  if (!wallFor(draft, index, op.wallId)) return;
  const provenance = provenanceOf(op);
  const opening: Opening = {
    id: op.id,
    name: op.name,
    typeId: op.typeId,
    wallId: op.wallId,
    type: op.type,
    offset: dimensionOf(op.offset, provenance),
    width: dimensionOf(op.width, provenance),
    height: dimensionOf(op.height, provenance),
    sill: dimensionOf(op.sill, provenance),
  };
  draft.model.openings = [...draft.model.openings, opening];
  touch(draft, index, op.id);
}

function removeOpening(draft: LayoutDraft, openingId: string, index: number) {
  if (!openingFor(draft, index, openingId)) return;
  draft.model.openings = draft.model.openings.filter(({ id }) => id !== openingId);
  touch(draft, index, openingId);
}

function apply(draft: LayoutDraft, op: LayoutOperation, index: number) {
  switch (op.kind) {
    case 'moveWall': {
      const wall = wallFor(draft, index, op.wallId);
      if (wall) moveWallLine(draft, wall, op.by, index, provenanceOf(op));
      return;
    }
    case 'setWallThickness':
      return setWallThickness(draft, op, index);
    case 'moveRoomEdge':
      return moveRoomEdge(draft, op, index);
    case 'setOpening':
      return setOpening(draft, op, index);
    case 'moveOpening':
      return moveOpening(draft, op, index);
    case 'addOpening':
      return addOpening(draft, op, index);
    case 'removeOpening':
      return removeOpening(draft, op.openingId, index);
    case 'splitRoom':
      return splitRoom(draft, op, index, provenanceOf(op));
    case 'mergeRooms':
      return mergeRooms(draft, op.roomIds, index);
  }
}

function changedIds<T extends { id: string }>(before: readonly T[], after: readonly T[]) {
  const previous = new Map(before.map((item) => [item.id, JSON.stringify(item)]));
  const next = new Set(after.map(({ id }) => id));
  return [
    ...after.filter((item) => previous.get(item.id) !== JSON.stringify(item)).map(({ id }) => id),
    ...before.filter(({ id }) => !next.has(id)).map(({ id }) => id),
  ];
}

const overlaps = (a: Polygon, b: Polygon) => {
  const left = a.map(vec);
  const right = b.map(vec);
  return (
    left.some((p) => pointInPolygon(p, right, 0.01)) ||
    right.some((p) => pointInPolygon(p, left, 0.01))
  );
};

function dependents(before: HomeModel, after: HomeModel, touched: Map<string, number>) {
  const rooms = after.rooms.filter(({ id }) => touched.has(id));
  const consequences: LayoutConsequence[] = [];
  for (const room of rooms) {
    const operation = touched.get(room.id) ?? 0;
    const was = before.rooms.find(({ id }) => id === room.id)?.outline ?? room.outline;
    for (const ceiling of after.ceilings ?? []) {
      if (ceiling.levelId !== room.levelId || !overlaps(ceiling.outline, was)) continue;
      consequences.push({
        operation,
        feature: 'ceiling',
        id: ceiling.id,
        effect: 'check',
        message: `Ceiling "${ceiling.id}" covers room "${room.id}": check its outline`,
      });
    }
    for (const stair of after.stairs ?? []) {
      const ends = [stair.path[0], stair.path.at(-1)].flatMap((p) => (p ? [vec(p)] : []));
      if (!ends.some((p) => pointInPolygon(p, was.map(vec), 0.01))) continue;
      consequences.push({
        operation,
        feature: 'stair',
        id: stair.id,
        effect: 'check',
        message: `Stair "${stair.id}" starts or ends in room "${room.id}": check its path`,
      });
    }
  }
  return consequences;
}

export function resolveLayout(
  before: HomeModel,
  operations: readonly LayoutOperation[],
): LayoutResolution {
  const draft: LayoutDraft = {
    model: structuredClone(before),
    touched: new Map(),
    consequences: [],
    issues: [],
    reshaped: new Set(),
  };
  for (const [index, op] of operations.entries()) {
    apply(draft, op, index);
    if (draft.issues.length) return { ok: false, issues: draft.issues };
  }
  const issues = checkLayout(before, draft.model, draft.touched, draft.reshaped);
  if (issues.length) return { ok: false, issues };
  const after = draft.model;
  return {
    ok: true,
    after,
    consequences: [...draft.consequences, ...dependents(before, after, draft.touched)],
    affected: [
      ...changedIds(before.rooms, after.rooms),
      ...changedIds(before.walls, after.walls),
      ...changedIds(before.openings, after.openings),
    ],
  };
}
