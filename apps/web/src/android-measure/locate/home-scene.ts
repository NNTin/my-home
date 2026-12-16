import {
  catalog,
  effectiveParams,
  floorPlan,
  footprintsOf,
  furnitureSize,
  seatOf,
  isOutdoorKind,
  transform,
  type HomeModel,
  type SeedPlacement,
  type Vec2,
} from '@my-home/shared';
import { ShapeUtils, Vector2 } from 'three';
import type { Mesh } from '../hands/mesh';
import type { PlanTransform } from './frame';

export type SolidKind = 'wall' | 'item';

export interface Solid {
  id: string;
  kind: SolidKind;
  polygon: Vec2[];
  bottom: number;
  top: number;
  seat?: number;
  outer?: boolean;
}

export interface HomeSolids {
  floors: Vec2[][];
  walls: Solid[];
  items: Solid[];
  barriers: Solid[];
}

type Placed = SeedPlacement & { removedAt?: string | null };
type Colour = readonly [number, number, number];

const FLOOR: Colour = [0.36, 0.38, 0.42];
const WALL: Colour = [0.82, 0.83, 0.86];
const OUTER: Colour = [0.7, 0.72, 0.78];
const ITEM: Colour = [0.62, 0.5, 0.36];
const EDGE: Colour = [0.16, 0.17, 0.2];
const types = new Map(catalog.types.map((type) => [type.id, type]));

function rectangle(start: Vec2, end: Vec2, thickness: number): Vec2[] {
  const length = Math.hypot(end[0] - start[0], end[1] - start[1]) || 1;
  const nx = (-(end[1] - start[1]) / length) * (thickness / 2);
  const nz = ((end[0] - start[0]) / length) * (thickness / 2);
  return [
    [start[0] + nx, start[1] + nz],
    [end[0] + nx, end[1] + nz],
    [end[0] - nx, end[1] - nz],
    [start[0] - nx, start[1] - nz],
  ];
}

function itemsOf(placements: readonly Placed[], levelId: string): Solid[] {
  return placements.flatMap((placement) => {
    const type = types.get(placement.typeId);
    if (!type || placement.levelId !== levelId || placement.removedAt) return [];
    if (type.footprint === 'none' || isOutdoorKind(type) || placement.mounting === 'ceiling')
      return [];
    const { values } = effectiveParams(type, placement.params);
    const bottom = placement.elevation ?? 0;
    const top = bottom + furnitureSize(values).height;
    const seat = seatOf(values);
    const { x, z } = placement.position;
    return footprintsOf(type, values).map((local, part) => ({
      id: `${placement.id}/${part}`,
      kind: 'item' as const,
      polygon: transform(local, [x, z], placement.rotationY),
      bottom,
      top,
      ...(seat !== undefined && { seat: bottom + seat }),
    }));
  });
}

export function homeSolids(
  home: HomeModel,
  placements: readonly Placed[],
  levelId: string,
): HomeSolids {
  const plan = floorPlan(home, levelId);
  if (!plan) return { floors: [], walls: [], items: [], barriers: [] };
  const walls = plan.walls.flatMap((wall) =>
    (wall.spans ?? []).map((span, part) => ({
      id: `${wall.id}/${part}`,
      kind: 'wall' as const,
      polygon: span.polygon,
      bottom: span.bottom,
      top: span.top,
      outer: wall.kind === 'exterior',
    })),
  );
  const barriers = plan.walls
    .filter((wall) => wall.kind === 'exterior')
    .map((wall) => ({
      id: wall.id,
      kind: 'wall' as const,
      polygon: rectangle(wall.start, wall.end, wall.thickness),
      bottom: 0,
      top: Infinity,
    }));
  return {
    floors: plan.rooms.map((room) => room.outline),
    walls,
    items: itemsOf(placements, levelId),
    barriers,
  };
}

const shade = (c: Colour, f: number): Colour => [c[0] * f, c[1] * f, c[2] * f];

function triangle(
  out: number[],
  points: readonly (readonly [number, number, number])[],
  c: Colour,
) {
  for (const [x, y, z] of points) out.push(x, y, z, c[0], c[1], c[2]);
}

function flat(out: number[], polygon: readonly Vec2[], y: number, colour: Colour) {
  const corners = polygon.map(([x, z]) => new Vector2(x, z));
  for (const [a, b, c] of ShapeUtils.triangulateShape(corners, [])) {
    const at = (index: number | undefined): [number, number, number] => {
      const corner = polygon[index ?? 0] ?? [0, 0];
      return [corner[0], y, corner[1]];
    };
    triangle(out, [at(a), at(b), at(c)], colour);
  }
}

function prism(mesh: Mesh, { polygon, bottom, top }: Solid, colour: Colour) {
  flat(mesh.triangles, polygon, top, colour);
  if (bottom > 0) flat(mesh.triangles, polygon, bottom, shade(colour, 0.6));
  polygon.forEach(([ax, az], index) => {
    const [bx, bz] = polygon[(index + 1) % polygon.length] ?? [ax, az];
    const length = Math.hypot(bx - ax, bz - az) || 1;
    const side = shade(colour, 0.62 + 0.28 * Math.abs((bz - az) / length));
    triangle(
      mesh.triangles,
      [
        [ax, bottom, az],
        [bx, bottom, bz],
        [bx, top, bz],
      ],
      side,
    );
    triangle(
      mesh.triangles,
      [
        [ax, bottom, az],
        [bx, top, bz],
        [ax, top, az],
      ],
      side,
    );
    mesh.lines.push(ax, top, az, ...EDGE, bx, top, bz, ...EDGE);
  });
}

export function sceneMesh(solids: HomeSolids): Mesh {
  const mesh: Mesh = { triangles: [], lines: [] };
  for (const floor of solids.floors) flat(mesh.triangles, floor, 0, FLOOR);
  for (const wall of solids.walls) prism(mesh, wall, wall.outer ? OUTER : WALL);
  for (const item of solids.items) prism(mesh, item, ITEM);
  return mesh;
}

const CUBE: Colour = [0.3, 0.5, 0.85];
const HELD: Colour = [1, 0.9, 0.45];

export function cubeMesh(at: { x: number; z: number }, size: number, held: boolean): Mesh {
  const mesh: Mesh = { triangles: [], lines: [] };
  const h = size / 2;
  const polygon: Vec2[] = [
    [at.x - h, at.z - h],
    [at.x + h, at.z - h],
    [at.x + h, at.z + h],
    [at.x - h, at.z + h],
  ];
  prism(mesh, { id: 'cube', kind: 'item', polygon, bottom: 0, top: size }, held ? HELD : CUBE);
  return mesh;
}

export function homeToXr(plan: PlanTransform, floorY: number): Float32Array {
  const c = Math.cos(plan.yaw);
  const s = Math.sin(plan.yaw);
  const tx = -(plan.tx * c - plan.tz * s);
  const tz = -(plan.tx * s + plan.tz * c);
  return new Float32Array([c, 0, s, 0, 0, 1, 0, 0, -s, 0, c, 0, tx, floorY, tz, 1]);
}
