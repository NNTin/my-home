import type { HomeModel, Opening, Point, Room, Wall } from './home-model';
import {
  axesOf,
  dimensionOf,
  movePoint,
  onWall,
  overlapAlong,
  outsideWall,
  parallelWalls,
  railShift,
  SAME_M,
  SLACK_M,
  vec,
  wallLine,
  type Provenance,
} from './layout-geometry';
import type { LayoutConsequence, LayoutOperationIssue } from './layout-operations';
import { dot, length, scale, sub, type Vec2 } from './plan-maths';

export interface LayoutDraft {
  model: HomeModel;
  touched: Map<string, number>;
  consequences: LayoutConsequence[];
  issues: LayoutOperationIssue[];
  reshaped: Set<string>;
}

export function refuse(draft: LayoutDraft, operation: number, id: string, message: string) {
  draft.issues.push({ operation, id, path: `operations.${operation}`, message });
}

export function touch(draft: LayoutDraft, operation: number, id: string) {
  draft.touched.set(id, operation);
}

export const fixedWallMessage = (wall: Wall) =>
  `Wall "${wall.id}" is an exterior wall: its position and thickness are surveyed and fixed`;

const unit = (v: Vec2): Vec2 => scale(v, 1 / (length(v) || 1));

interface Move {
  line: Wall[];
  normal: Vec2;
  by: number;
  provenance: Provenance;
}

const gapTo = (point: Vec2, walls: readonly Wall[]) =>
  Math.min(...walls.map((wall) => outsideWall(point, wall)));

function heldElsewhere(point: Vec2, move: Move, others: Wall[], ties: boolean) {
  const gap = gapTo(point, move.line);
  if (gap < -SAME_M || (!ties && gap <= SAME_M)) return false;
  return others.some(
    (other) =>
      move.line.some((wall) => parallelWalls(wall, other)) &&
      onWall(point, other) &&
      (ties ? outsideWall(point, other) <= gap + SAME_M : outsideWall(point, other) < gap),
  );
}

function sideFollows(a: Vec2, b: Vec2, move: Move, others: Wall[]) {
  const along = Math.max(...move.line.map((wall) => overlapAlong(a, b, wall)));
  if (along <= SLACK_M) return false;
  const gap = Math.max(gapTo(a, move.line), gapTo(b, move.line));
  if (gap < -SAME_M) return true;
  return !others.some((other) => {
    const length = overlapAlong(a, b, other);
    if (length <= SLACK_M || !move.line.some((wall) => parallelWalls(wall, other))) return false;
    const there = Math.max(outsideWall(a, other), outsideWall(b, other));
    const closer = gap > SAME_M && there < gap - SAME_M;
    return closer || (Math.abs(there - gap) <= SAME_M && length > along);
  });
}

function movedLine(move: Move, others: Wall[]) {
  const delta = scale(move.normal, move.by);
  const endShift = (point: Point): Vec2 => {
    const abutting = others.find((wall) => onWall(vec(point), wall));
    return (abutting && railShift(axesOf(abutting).along, move.normal, move.by)) ?? delta;
  };
  return move.line.map((wall) => ({
    ...wall,
    start: movePoint(wall.start, endShift(wall.start), move.provenance),
    end: movePoint(wall.end, endShift(wall.end), move.provenance),
  }));
}

function followingWalls(move: Move, others: Wall[]) {
  const onLine = (point: Point) => move.line.some((wall) => onWall(vec(point), wall));
  return others.flatMap((wall) => {
    const both = onLine(wall.start) && onLine(wall.end);
    const ends = [wall.start, wall.end].map(
      (point) => onLine(point) && !heldElsewhere(vec(point), move, others, both),
    );
    const shift = ends.some(Boolean) && railShift(axesOf(wall).along, move.normal, move.by);
    if (!shift) return [];
    const start = ends[0] ? movePoint(wall.start, shift, move.provenance) : wall.start;
    const end = ends[1] ? movePoint(wall.end, shift, move.provenance) : wall.end;
    return start === wall.start && end === wall.end ? [] : [{ ...wall, start, end }];
  });
}

function followingRoom(room: Room, move: Move, others: Wall[], reach: number): Room | undefined {
  const points = room.outline.map(vec);
  const count = points.length;
  const at = (i: number) => points[((i % count) + count) % count] ?? [0, 0];
  const delta = scale(move.normal, move.by);
  const follows = points.map(
    (here, i) =>
      (move.line.some((wall) => onWall(here, wall, reach)) &&
        !heldElsewhere(here, move, others, false)) ||
      sideFollows(at(i - 1), here, move, others) ||
      sideFollows(here, at(i + 1), move, others),
  );
  if (!follows.some(Boolean)) return undefined;
  const outline = room.outline.map((point, i) => {
    if (!follows[i]) return point;
    const here = at(i);
    const shift =
      [sub(here, at(i - 1)), sub(at(i + 1), here)]
        .map((edge) => railShift(unit(edge), move.normal, move.by))
        .find((rail) => rail !== undefined) ?? delta;
    return movePoint(point, shift, move.provenance);
  });
  return outline.some((point, i) => point !== room.outline[i]) ? { ...room, outline } : undefined;
}

function rebasedOpening(opening: Opening, before: Wall, after: Wall, provenance: Provenance) {
  const shift = sub(vec(after.start), vec(before.start));
  const offset = opening.offset.value - dot(shift, axesOf(before).along);
  if (Math.abs(offset - opening.offset.value) < SAME_M) return undefined;
  return { ...opening, offset: dimensionOf(offset, provenance) };
}

function record(
  draft: LayoutDraft,
  index: number,
  consequence: Omit<LayoutConsequence, 'operation'>,
) {
  touch(draft, index, consequence.id);
  draft.consequences.push({ operation: index, ...consequence });
}

export function moveWallLine(
  draft: LayoutDraft,
  wall: Wall,
  by: number,
  index: number,
  provenance: Provenance,
) {
  const { model } = draft;
  const level = model.walls.filter(({ levelId }) => levelId === wall.levelId);
  const line = wallLine(level, wall);
  const fixed = line.find(({ kind }) => kind === 'exterior');
  if (fixed) return refuse(draft, index, wall.id, fixedWallMessage(fixed));
  const ids = new Set(line.map(({ id }) => id));
  const others = level.filter(({ id }) => !ids.has(id));
  const move: Move = { line, normal: axesOf(wall).normal, by, provenance };
  const followed = followingWalls(move, others);
  const reach = Math.max(...level.map(({ thickness }) => thickness.value)) / 2 + SLACK_M;
  const rooms = model.rooms
    .filter(({ levelId }) => levelId === wall.levelId)
    .flatMap((room) => followingRoom(room, move, others, reach) ?? []);
  const moved = new Map([...movedLine(move, others), ...followed].map((next) => [next.id, next]));
  const openings = model.openings.flatMap((opening) => {
    const after = moved.get(opening.wallId);
    const before = model.walls.find(({ id }) => id === opening.wallId);
    const next = after && before && rebasedOpening(opening, before, after, provenance);
    return next ? [next] : [];
  });
  const roomIds = new Map(rooms.map((room) => [room.id, room]));
  const openingIds = new Map(openings.map((opening) => [opening.id, opening]));
  model.walls = model.walls.map((current) => moved.get(current.id) ?? current);
  model.rooms = model.rooms.map((current) => roomIds.get(current.id) ?? current);
  model.openings = model.openings.map((current) => openingIds.get(current.id) ?? current);
  for (const next of moved.values()) {
    const follows = next.id === wall.id ? 'moves' : `follows "${wall.id}"`;
    record(draft, index, {
      feature: 'wall',
      id: next.id,
      effect: 'moved',
      message: `Wall "${next.id}" ${follows}`,
    });
  }
  for (const room of rooms)
    record(draft, index, {
      feature: 'room',
      id: room.id,
      effect: 'resized',
      message: `Room "${room.id}" follows wall "${wall.id}"`,
    });
  for (const opening of model.openings.filter(({ wallId }) => ids.has(wallId)))
    record(draft, index, {
      feature: 'opening',
      id: opening.id,
      effect: 'moved',
      message: `Opening "${opening.id}" moves with wall "${opening.wallId}"`,
    });
  for (const opening of openings) touch(draft, index, opening.id);
}
