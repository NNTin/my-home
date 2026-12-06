import { pointInPolygon, type Vec2 } from '@my-home/shared';
import { cellAt, distanceField, type DistanceField } from './field';
import type { LocateMap, Segment } from './map';
import type { PlanPoint } from './match';

const FIELD_CELL_M = 0.075;
const FLOOR_REACH_M = 0.75;
const MIN_GRID_M = 0.3;
const MAX_GRID = 2_500;

export interface TrajectoryMap {
  walls: Segment[];
  crossings: Segment[];
  openCrossings: Segment[];
  ranges: DistanceField;
  floor: DistanceField;
  objects?: DistanceField;
  areas: Vec2[][];
  names: string[];
  grid: PlanPoint[];
}

function boundaryOf(polygon: Vec2[]): Segment[] {
  return polygon.flatMap(([ax, az], index) => {
    const b = polygon[(index + 1) % polygon.length];
    return b ? [{ ax, az, bx: b[0], bz: b[1], weight: 1 }] : [];
  });
}

const inRoom = (areas: Vec2[][], x: number, z: number) =>
  areas.findIndex((polygon) => pointInPolygon([x, z], polygon));

export const trajectoryRoom = (map: TrajectoryMap, point: PlanPoint) =>
  inRoom(map.areas, point.x, point.z);

export function resolvedRoom(map: TrajectoryMap, point: PlanPoint): number {
  const index = trajectoryRoom(map, point);
  const outline = map.areas[index];
  if (!outline) return -1;
  for (const { ax, az, bx, bz } of boundaryOf(outline)) {
    const dx = bx - ax;
    const dz = bz - az;
    const lengthSq = dx * dx + dz * dz;
    if (lengthSq === 0) continue;
    const along = Math.max(0, Math.min(1, ((point.x - ax) * dx + (point.z - az) * dz) / lengthSq));
    if (Math.hypot(point.x - ax - along * dx, point.z - az - along * dz) < 0.28) return -1;
  }
  return index;
}

function floorOf(areas: Vec2[][]) {
  const field = distanceField(areas.flatMap(boundaryOf), FIELD_CELL_M, FLOOR_REACH_M);
  for (let row = 0; row < field.rows; row++)
    for (let col = 0; col < field.cols; col++) {
      const x = field.originX + col * field.cell;
      const z = field.originZ + row * field.cell;
      if (inRoom(areas, x, z) >= 0) field.distance[row * field.cols + col] = 0;
    }
  return field;
}

function gridOf(floor: DistanceField) {
  const step = Math.max(MIN_GRID_M, Math.sqrt((floor.cols * floor.rows) / MAX_GRID) * floor.cell);
  const positions: PlanPoint[] = [];
  for (let col = 0; col < floor.cols * floor.cell; col += step)
    for (let row = 0; row < floor.rows * floor.cell; row += step) {
      const x = floor.originX + col;
      const z = floor.originZ + row;
      if (floor.distance[cellAt(floor, x, z)] === 0) positions.push({ x, z });
    }
  return positions;
}

function paddedOpening(door: Segment): Segment {
  const dx = door.bx - door.ax;
  const dz = door.bz - door.az;
  const pad = 0.38 / Math.hypot(dx, dz);
  return {
    ...door,
    ax: door.ax - pad * dx,
    az: door.az - pad * dz,
    bx: door.bx + pad * dx,
    bz: door.bz + pad * dz,
  };
}

export function trajectoryMap(map: LocateMap): TrajectoryMap | undefined {
  const { recovery } = map;
  if (!recovery?.areas.length || !recovery.pathWalls) return undefined;
  const walls = map.segments.filter((wall) => wall.levelId === recovery.levelId);
  if (!walls.length) return undefined;
  const floor = floorOf(recovery.areas);
  return {
    walls,
    crossings: recovery.pathWalls,
    openCrossings: (recovery.doors ?? []).map(paddedOpening),
    ranges: distanceField(walls, FIELD_CELL_M, 0.55),
    floor,
    objects: recovery.objects?.length
      ? distanceField(recovery.objects, FIELD_CELL_M, 0.36)
      : undefined,
    areas: recovery.areas,
    names: recovery.names ?? [],
    grid: gridOf(floor),
  };
}

export function firstIntersection(
  a: PlanPoint,
  b: PlanPoint,
  walls: readonly Segment[],
  limit = Infinity,
) {
  const x = b.x - a.x;
  const z = b.z - a.z;
  const bounded = Number.isFinite(limit);
  const endX = a.x + x * limit;
  const endZ = a.z + z * limit;
  const minX = Math.min(a.x, endX);
  const maxX = Math.max(a.x, endX);
  const minZ = Math.min(a.z, endZ);
  const maxZ = Math.max(a.z, endZ);
  let first = Infinity;
  for (const { ax, az, bx, bz } of walls) {
    if (
      bounded &&
      ((ax < minX && bx < minX) ||
        (ax > maxX && bx > maxX) ||
        (az < minZ && bz < minZ) ||
        (az > maxZ && bz > maxZ))
    )
      continue;
    const wx = bx - ax;
    const wz = bz - az;
    const denominator = x * wz - z * wx;
    if (Math.abs(denominator) < 1e-8) continue;
    const dx = ax - a.x;
    const dz = az - a.z;
    const alongWall = (dx * z - dz * x) / denominator;
    const alongRay = (dx * wz - dz * wx) / denominator;
    if (alongWall >= 0 && alongWall <= 1 && alongRay > 0.025 && alongRay <= limit)
      first = Math.min(first, alongRay);
  }
  return first;
}
