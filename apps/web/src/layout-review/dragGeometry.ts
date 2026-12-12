import {
  add,
  dot,
  length,
  pointInPolygon,
  scale,
  sub,
  type HomeModel,
  type Opening,
  type Room,
  type Vec2,
  type Wall,
} from '@my-home/shared';
import { alongWalls, type LayoutOperation } from '@my-home/shared/layout';
import { toOutline, toVec2 } from '../geom/plan';

export interface Segment {
  start: Vec2;
  end: Vec2;
}
export interface RoomEdge extends Segment {
  room: Room;
}
export type OpeningHandle = 'move' | 'start' | 'end';
export type Check = (operation: LayoutOperation) => string | undefined;
export interface DragStep {
  operation?: LayoutOperation;
  limit?: string;
}
export type DragOperation = (movement: Vec2) => DragStep;

const cm = (metres: number) => Math.round(metres * 100) / 100;
const mm = (metres: number) => Math.round(metres * 1000) / 1000;

export const EXTERIOR_SIDE = 'This side lies on an exterior wall, which is surveyed and fixed.';
export const NO_WALL_SIDE = 'This side has no wall to move.';

export function roomEdges(room: Room): RoomEdge[] {
  return room.outline.flatMap((point, index) => {
    const next = room.outline[index + 1] ?? room.outline[0];
    return next ? [{ room, start: toVec2(point), end: toVec2(next) }] : [];
  });
}

function axes({ start, end }: Segment) {
  const offset = sub(end, start);
  const metres = length(offset);
  const along = scale(offset, 1 / (metres || 1));
  const across: Vec2 = [-along[1], along[0]];
  return { along, across, metres };
}

export const wallSegment = (wall: Wall): Segment => ({
  start: toVec2(wall.start),
  end: toVec2(wall.end),
});

export function openingSegment(wall: Wall, opening: Opening): Segment {
  const line = wallSegment(wall);
  const { along } = axes(line);
  const start = add(line.start, scale(along, opening.offset.value));
  return { start, end: add(start, scale(along, opening.width.value)) };
}

function remembered(check: Check): Check {
  const seen = new Map<string, string | undefined>();
  return (operation) => {
    const key = JSON.stringify(operation);
    if (!seen.has(key)) seen.set(key, check(operation));
    return seen.get(key);
  };
}

export function limitedStep(
  check: Check,
  make: (value: number) => LayoutOperation,
  target: number,
): DragStep {
  if (!target) return {};
  if (!check(make(target))) return { operation: make(target) };
  let good = 0;
  let bad = target;
  for (let i = 0; i < 12; i += 1) {
    const middle = cm((good + bad) / 2);
    if (middle === good || middle === bad) break;
    if (check(make(middle))) bad = middle;
    else good = middle;
  }
  const limit = check(make(bad));
  return { ...(good && { operation: make(good) }), ...(limit !== undefined && { limit }) };
}

function outwardOf(edge: RoomEdge) {
  const { across } = axes(edge);
  const middle = scale(add(edge.start, edge.end), 0.5);
  const inside = pointInPolygon(add(middle, scale(across, 0.05)), toOutline(edge.room.outline));
  return inside ? scale(across, -1) : across;
}

export function dragRoomEdge(
  model: HomeModel,
  edge: RoomEdge,
  check: Check,
): DragOperation | string {
  const level = model.walls.filter(({ levelId }) => levelId === edge.room.levelId);
  const along = level.filter((wall) => alongWalls(edge.start, edge.end, [wall]));
  const wall = along.find(({ kind }) => kind === 'interior');
  if (!wall) return along.length ? EXTERIOR_SIDE : NO_WALL_SIDE;
  const outward = outwardOf(edge);
  const checked = remembered(check);
  const make = (by: number): LayoutOperation => ({
    kind: 'moveRoomEdge',
    roomId: edge.room.id,
    wallId: wall.id,
    by,
  });
  return (movement) => limitedStep(checked, make, cm(dot(movement, outward)));
}

export function dragOpening(
  wall: Wall,
  opening: Opening,
  handle: OpeningHandle,
  check: Check,
): DragOperation {
  const { along } = axes(wallSegment(wall));
  const offset = opening.offset.value;
  const width = opening.width.value;
  const checked = remembered(check);
  const make = (shift: number): LayoutOperation => {
    if (handle === 'move')
      return { kind: 'setOpening', openingId: opening.id, offset: mm(offset + shift) };
    if (handle === 'end')
      return { kind: 'setOpening', openingId: opening.id, width: mm(width + shift) };
    return {
      kind: 'setOpening',
      openingId: opening.id,
      offset: mm(offset + shift),
      width: mm(width - shift),
    };
  };
  return (movement) => limitedStep(checked, make, cm(dot(movement, along)));
}
