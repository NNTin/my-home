import type { HomeModel, Opening, Point, Wall } from '@my-home/shared';
import {
  axesOf,
  previewGeometry,
  resolveLayout,
  vec,
  wallLine,
  type GeometryEdits,
  type LayoutOperation,
} from '@my-home/shared/layout';

const SAME = 0.002;
const near = (a: number, b: number) => Math.abs(a - b) < SAME;
const samePoint = (a: Point, b: Point) => near(a.x.value, b.x.value) && near(a.z.value, b.z.value);

function normalShift(before: Wall, after: Wall) {
  const { normal } = axesOf(before);
  const shift = (from: Point, to: Point) => {
    const [x, z] = vec(from);
    const [nx, nz] = vec(to);
    return (nx - x) * normal[0] + (nz - z) * normal[1];
  };
  return [shift(before.start, after.start), shift(before.end, after.end)] as const;
}

function wallOperations(model: HomeModel, draft: HomeModel): LayoutOperation[] {
  const saved = new Map(model.walls.map((wall) => [wall.id, wall]));
  const moved = new Set<string>();
  const operations: LayoutOperation[] = [];
  for (const wall of draft.walls) {
    const before = saved.get(wall.id);
    if (!before) continue;
    if (!near(wall.thickness.value, before.thickness.value))
      operations.push({
        kind: 'setWallThickness',
        wallId: wall.id,
        thickness: wall.thickness.value,
      });
    const [start, end] = normalShift(before, wall);
    if (moved.has(wall.id) || near(start, 0) || !near(start, end)) continue;
    const level = model.walls.filter(({ levelId }) => levelId === before.levelId);
    for (const member of wallLine(level, before)) moved.add(member.id);
    operations.push({ kind: 'moveWall', wallId: wall.id, by: Math.round(start * 1000) / 1000 });
  }
  return operations;
}

function openingOperation(before: Opening | undefined, after: Opening): LayoutOperation[] {
  if (!before)
    return [
      {
        kind: 'addOpening',
        id: after.id,
        name: after.name,
        wallId: after.wallId,
        type: after.type,
        typeId: after.typeId,
        offset: after.offset.value,
        width: after.width.value,
        height: after.height.value,
        sill: after.sill.value,
      },
    ];
  if (before.wallId !== after.wallId)
    return [
      {
        kind: 'moveOpening',
        openingId: after.id,
        toWallId: after.wallId,
        offset: after.offset.value,
      },
    ];
  const changed = (key: 'offset' | 'width' | 'height' | 'sill') =>
    near(before[key].value, after[key].value) ? {} : { [key]: after[key].value };
  const values = {
    ...changed('offset'),
    ...changed('width'),
    ...changed('height'),
    ...changed('sill'),
  };
  return Object.keys(values).length ? [{ kind: 'setOpening', openingId: after.id, ...values }] : [];
}

function differing(resolved: HomeModel, draft: HomeModel) {
  const byId = <T extends { id: string }>(items: T[]) => new Map(items.map((i) => [i.id, i]));
  const rooms = byId(resolved.rooms);
  const walls = byId(resolved.walls);
  const openings = byId(resolved.openings);
  const ids: string[] = [];
  for (const room of draft.rooms) {
    const other = rooms.get(room.id);
    const same =
      other?.outline.length === room.outline.length &&
      room.outline.every((p, i) => {
        const q = other.outline[i];
        return q !== undefined && samePoint(p, q);
      });
    if (!same) ids.push(room.id);
  }
  for (const wall of draft.walls) {
    const other = walls.get(wall.id);
    if (
      !other ||
      !samePoint(other.start, wall.start) ||
      !samePoint(other.end, wall.end) ||
      !near(other.height.value, wall.height.value) ||
      !near(other.thickness.value, wall.thickness.value)
    )
      ids.push(wall.id);
  }
  for (const opening of draft.openings) {
    const other = openings.get(opening.id);
    const keys = ['offset', 'width', 'height', 'sill'] as const;
    if (
      other?.wallId !== opening.wallId ||
      keys.some((key) => !near(other[key].value, opening[key].value))
    )
      ids.push(opening.id);
  }
  return ids;
}

export function geometryOperations(model: HomeModel, geometry: GeometryEdits): LayoutOperation[] {
  const draft = previewGeometry(model, geometry);
  const walls = wallOperations(model, draft);
  const moved = resolveLayout(model, walls);
  const base = moved.ok ? moved.after : model;
  const saved = new Map(base.openings.map((opening) => [opening.id, opening]));
  const operations = [
    ...walls,
    ...draft.openings.flatMap((opening) => openingOperation(saved.get(opening.id), opening)),
  ];
  const result = resolveLayout(model, operations);
  if (!result.ok) return operations;
  const unsupported = differing(result.after, draft);
  if (unsupported.length)
    throw new Error(
      `These edits cannot be saved yet: ${unsupported.join(', ')}. Move whole walls or room sides, and doors and windows along their wall.`,
    );
  return operations;
}
