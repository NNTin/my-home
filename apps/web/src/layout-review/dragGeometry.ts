import {
  add,
  dot,
  length,
  scale,
  sub,
  wallLength,
  type Dimension,
  type HomeModel,
  type Opening,
  type Point,
  type Room,
  type Vec2,
  type Wall,
} from '@my-home/shared';
import { validRoomOutline, type GeometryEdits } from '@my-home/shared/layout';
import { toVec2 } from '../geom/plan';

export const dimension = (value: number): Dimension => ({ value, source: 'mock' });

export interface Segment {
  start: Vec2;
  end: Vec2;
}
export interface RoomEdge extends Segment {
  room: Room;
}

const GRID = 0.01;
const CONNECTED_M = 0.22;
const MOVEMENT_NOTICE = 'The room edge has reached a connected wall or opening.';
const rounded = (metres: number) => Math.round(metres / GRID) / 100;
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

export type DragGeometry = (movement: Vec2) => GeometryEdits | undefined;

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

function openingNeighbours(model: HomeModel, wall: Wall, opening: Opening) {
  const left = opening.offset.value;
  const right = left + opening.width.value;
  let min = 0;
  let max = wallLength(wall);
  for (const other of model.openings) {
    if (other.wallId !== wall.id || other.id === opening.id) continue;
    const edge = other.offset.value;
    if (edge < left) min = Math.max(min, edge + other.width.value);
    else if (edge >= right - 0.001) max = Math.min(max, edge);
  }
  return { min, max };
}

export type OpeningHandle = 'move' | 'start' | 'end';

export function dragOpening(
  model: HomeModel,
  wall: Wall,
  opening: Opening,
  handle: OpeningHandle,
): DragGeometry {
  const { along } = axes(wallSegment(wall));
  const { min, max } = openingNeighbours(model, wall, opening);
  const start = opening.offset.value;
  const width = opening.width.value;
  const end = start + width;
  return (movement) => {
    const shift = rounded(dot(movement, along));
    if (!shift) return {};
    const offset =
      handle === 'start'
        ? clamp(start + shift, min, end - GRID)
        : handle === 'move'
          ? clamp(start + shift, min, max - width)
          : start;
    const to = handle === 'end' ? clamp(end + shift, start + GRID, max) : end;
    const nextWidth = to - offset;
    const normalized = handle === 'move' ? width : Math.round(nextWidth * 1000) / 1000;
    if (offset === start && normalized === width) return {};
    return {
      openings: [
        {
          ...opening,
          offset: offset === start ? opening.offset : dimension(Math.round(offset * 1000) / 1000),
          width: normalized === width ? opening.width : dimension(normalized),
        },
      ],
    };
  };
}

function nearSegment(point: Vec2, edge: Segment, reach: number) {
  const { along, across, metres } = axes(edge);
  const relative = sub(point, edge.start);
  const position = dot(relative, along);
  return (
    position >= -reach && position <= metres + reach && Math.abs(dot(relative, across)) <= reach
  );
}

function followsEdge(wall: Wall, edge: RoomEdge) {
  const { along, across, metres } = axes(edge);
  const line = wallSegment(wall);
  const wallAxis = axes(line);
  if (Math.abs(dot(along, wallAxis.along)) < 0.98) return false;
  const from = sub(line.start, edge.start);
  const to = sub(line.end, edge.start);
  if ([from, to].some((point) => Math.abs(dot(point, across)) > wall.thickness.value / 2 + 0.05))
    return false;
  const run = [dot(from, along), dot(to, along)];
  return Math.min(metres, Math.max(...run)) - Math.max(0, Math.min(...run)) > 0.05;
}

function followsBoundary(edge: RoomEdge, walls: Wall[]) {
  const lines = walls.filter((wall) => followsEdge(wall, edge)).map(wallSegment);
  return (point: Point) =>
    [edge, ...lines].some((line) => nearSegment(toVec2(point), line, CONNECTED_M));
}

function shifted(point: Point, delta: Vec2): Point {
  const [x, z] = add(toVec2(point), delta).map((value) => Math.round(value * 1000) / 1000);
  return {
    x: x === undefined || Math.abs(x - point.x.value) < 0.0005 ? point.x : dimension(x),
    z: z === undefined || Math.abs(z - point.z.value) < 0.0005 ? point.z : dimension(z),
  };
}

function openingChanges(model: HomeModel, walls: Wall[]) {
  const previous = new Map(model.walls.map((wall) => [wall.id, wall]));
  const changed = new Map(walls.map((wall) => [wall.id, wall]));
  const openings: Opening[] = [];
  for (const opening of model.openings) {
    const from = previous.get(opening.wallId);
    const to = changed.get(opening.wallId);
    if (!from || !to) continue;
    const lengthAfter = wallLength(to);
    const startMoved = from.start !== to.start && from.end === to.end;
    const lengthChange = startMoved ? lengthAfter - wallLength(from) : 0;
    const offset = Math.round((opening.offset.value + lengthChange) * 1000) / 1000;
    if (offset < 0 || offset + opening.width.value > lengthAfter + 0.001) return;
    if (offset !== opening.offset.value) openings.push({ ...opening, offset: dimension(offset) });
  }
  return openings;
}

type Connected = (point: Point) => boolean;

const winding = (room: Room) =>
  Math.sign(
    roomEdges(room).reduce(
      (area, { start: [x, z], end: [nextX, nextZ] }) => area + x * nextZ - nextX * z,
      0,
    ),
  );

const movedRooms = (rooms: Room[], connected: Connected, delta: Vec2) =>
  rooms.flatMap((room) =>
    room.outline.some(connected)
      ? [
          {
            ...room,
            outline: room.outline.map((point) =>
              connected(point) ? shifted(point, delta) : point,
            ),
          },
        ]
      : [],
  );

const movedWalls = (walls: Wall[], connected: Connected, delta: Vec2) =>
  walls.flatMap((wall) => {
    const start = connected(wall.start) ? shifted(wall.start, delta) : wall.start;
    const end = connected(wall.end) ? shifted(wall.end, delta) : wall.end;
    return start !== wall.start || end !== wall.end ? [{ ...wall, start, end }] : [];
  });

export function dragRoomEdge(model: HomeModel, edge: RoomEdge): DragGeometry {
  const rooms = model.rooms.filter((room) => room.levelId === edge.room.levelId);
  const walls = model.walls.filter((wall) => wall.levelId === edge.room.levelId);
  const connected = followsBoundary(edge, walls);
  const { across } = axes(edge);
  const directions = new Map(rooms.map((room) => [room.id, winding(room)]));
  const wallDirections = new Map(
    walls.map((wall) => [wall.id, sub(toVec2(wall.end), toVec2(wall.start))]),
  );
  return (movement) => {
    const shift = rounded(dot(movement, across));
    if (!shift) return {};
    const delta = scale(across, shift);
    const resized = movedRooms(rooms, connected, delta);
    const adjusted = movedWalls(walls, connected, delta);
    if (
      resized.some(
        (room) => winding(room) !== directions.get(room.id) || !validRoomOutline(room.outline),
      )
    )
      return;
    if (
      adjusted.some((wall) => {
        const direction = wallDirections.get(wall.id);
        return (
          wallLength(wall) < GRID ||
          (direction && dot(direction, sub(toVec2(wall.end), toVec2(wall.start))) <= 0)
        );
      })
    )
      return;
    const openings = openingChanges(model, adjusted);
    if (!openings) return;
    return { rooms: resized, walls: adjusted, openings };
  };
}

export const roomDragLimit = MOVEMENT_NOTICE;
