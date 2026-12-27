import { catalog } from '../catalog/catalog';
import { defaultParams } from '../catalog/effective';
import { wallLength, type HomeModel, type Opening, type Wall } from './home-model';
import { roomAt, type RoomRef } from './photos';
import { add, pointInPolygon, scale, type Vec2 } from './plan-maths';

export const WINDOW_BOARD_RISE = 0.02;
export const WINDOW_BOARD_BEYOND = 0.03;
const OUTSIDE_PROBE = 0.1;

export interface WindowBoard {
  id: string;
  levelId: string;
  top: number;
  polygon: Vec2[];
}

interface BoardDesign {
  thickness: number;
  overhang: number;
  frameDepth: number;
  frameSetback: number;
}

interface WallLine {
  start: Vec2;
  dir: Vec2;
  normal: Vec2;
  depth: number;
}

const numberIn = (values: Record<string, unknown>, key: string) => {
  const value = values[key];
  return typeof value === 'number' ? value : undefined;
};

function designOf(typeId: string): BoardDesign | undefined {
  const type = catalog.get(typeId);
  if (!type) return undefined;
  const values = defaultParams(type);
  const [thickness, overhang, frameDepth, frameSetback] = [
    'boardThickness',
    'boardOverhang',
    'frameDepth',
    'frameSetback',
  ].map((key) => numberIn(values, key));
  if (thickness === undefined || overhang === undefined || frameSetback === undefined)
    return undefined;
  return { thickness, overhang, frameDepth: frameDepth ?? 0, frameSetback };
}

function lineOf(wall: Wall): WallLine | undefined {
  const length = wallLength(wall);
  if (length <= 0) return undefined;
  const start: Vec2 = [wall.start.x.value, wall.start.z.value];
  const dir: Vec2 = [
    (wall.end.x.value - start[0]) / length,
    (wall.end.z.value - start[1]) / length,
  ];
  return { start, dir, normal: [-dir[1], dir[0]], depth: wall.thickness.value };
}

function acrossOf(design: BoardDesign, depth: number) {
  const frameDepth = Math.min(design.frameDepth, depth);
  const setback = Math.min(Math.max(design.frameSetback, 0), Math.max(0, depth - frameDepth));
  return { frame: depth / 2 - setback - frameDepth, room: -depth / 2 - design.overhang };
}

function boardOf(
  opening: Opening,
  line: WallLine,
  footprint: Vec2[],
  levelId: string,
): WindowBoard | undefined {
  const design = designOf(opening.typeId);
  if (!design || opening.sill.value < design.thickness - WINDOW_BOARD_RISE) return undefined;
  const { frame, room } = acrossOf(design, line.depth);
  if (frame <= room) return undefined;
  const centre = add(line.start, scale(line.dir, opening.offset.value + opening.width.value / 2));
  const probe = add(centre, scale(line.normal, line.depth / 2 + OUTSIDE_PROBE));
  const outside = pointInPolygon(probe, footprint) ? -1 : 1;
  const half = opening.width.value / 2 + WINDOW_BOARD_BEYOND;
  const at = (along: number, across: number) =>
    add(add(centre, scale(line.dir, along)), scale(line.normal, outside * across));
  return {
    id: opening.id,
    levelId,
    top: opening.sill.value + WINDOW_BOARD_RISE,
    polygon: [at(-half, room), at(half, room), at(half, frame), at(-half, frame)],
  };
}

export function windowBoards(model: HomeModel, levelId: string): WindowBoard[] {
  const footprint = model.building.footprint.map((p): Vec2 => [p.x.value, p.z.value]);
  return model.walls
    .filter((wall) => wall.levelId === levelId)
    .flatMap((wall) => {
      const line = lineOf(wall);
      if (!line) return [];
      return model.openings
        .filter((o) => o.wallId === wall.id)
        .flatMap((o) => boardOf(o, line, footprint, levelId) ?? []);
    });
}

export function placementRoomAt(
  model: HomeModel,
  levelId: string | null | undefined,
  point: { x: number; z: number },
): RoomRef | null {
  const inside = roomAt(model, levelId, point);
  if (inside || !levelId) return inside;
  const board = windowBoards(model, levelId).find((b) =>
    pointInPolygon([point.x, point.z], b.polygon),
  );
  const [a, b] = board?.polygon ?? [];
  if (!a || !b) return null;
  const [x, z] = scale(add(a, b), 0.5);
  return roomAt(model, levelId, { x, z });
}
