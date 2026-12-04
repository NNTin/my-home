import { CUBE_SIZE, corners, destination, ROOM_HALF, WALL_HEIGHT, type Room } from './room';

export const BONES: readonly (readonly [number, number])[] = [
  [0, 1],
  [1, 2],
  [2, 3],
  [3, 4],
  [0, 5],
  [5, 6],
  [6, 7],
  [7, 8],
  [5, 9],
  [9, 10],
  [10, 11],
  [11, 12],
  [9, 13],
  [13, 14],
  [14, 15],
  [15, 16],
  [13, 17],
  [0, 17],
  [17, 18],
  [18, 19],
  [19, 20],
];

export const STRIDE = 6;

type Colour = readonly [number, number, number];
interface Point3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

const FLOOR: Colour = [0.16, 0.17, 0.2];
const GRID: Colour = [0.32, 0.34, 0.4];
const WALLS: readonly Colour[] = [
  [0.55, 0.57, 0.62],
  [0.48, 0.5, 0.55],
  [0.6, 0.62, 0.67],
  [0.44, 0.46, 0.51],
];
const CUBE: Colour = [0.3, 0.5, 0.85];
const TARGET: Colour = [0.98, 0.7, 0.2];
const HELD: Colour = [1, 0.9, 0.45];
const RING: Colour = [0.7, 0.72, 0.78];
const RING_TARGET: Colour = [0.98, 0.7, 0.2];
const RAY: Colour = [1, 0.9, 0.45];

const vertex = (out: number[], p: Point3, c: Colour) => out.push(p.x, p.y, p.z, c[0], c[1], c[2]);

function quad(out: number[], a: Point3, b: Point3, c: Point3, d: Point3, colour: Colour) {
  for (const p of [a, b, c, a, c, d]) vertex(out, p, colour);
}

function line(out: number[], a: Point3, b: Point3, colour: Colour) {
  vertex(out, a, colour);
  vertex(out, b, colour);
}

const shade = (c: Colour, f: number): Colour => [c[0] * f, c[1] * f, c[2] * f];

function box(out: number[], centre: Point3, half: number, colour: Colour) {
  const p = (x: number, y: number, z: number) => ({
    x: centre.x + x * half,
    y: centre.y + y * half,
    z: centre.z + z * half,
  });
  quad(out, p(-1, 1, -1), p(1, 1, -1), p(1, 1, 1), p(-1, 1, 1), colour);
  quad(out, p(-1, -1, 1), p(1, -1, 1), p(1, 1, 1), p(-1, 1, 1), shade(colour, 0.85));
  quad(out, p(-1, -1, -1), p(1, -1, -1), p(1, 1, -1), p(-1, 1, -1), shade(colour, 0.7));
  quad(out, p(1, -1, -1), p(1, -1, 1), p(1, 1, 1), p(1, 1, -1), shade(colour, 0.78));
  quad(out, p(-1, -1, -1), p(-1, -1, 1), p(-1, 1, 1), p(-1, 1, -1), shade(colour, 0.62));
}

export interface Mesh {
  triangles: number[];
  lines: number[];
}

export function roomMesh(room: Room, target: number | null, held: number | null): Mesh {
  const triangles: number[] = [];
  const lines: number[] = [];
  const y = room.floorY;
  const [a, b, c, d] = corners(room).map((spot) => ({ x: spot.x, y, z: spot.z }));
  quad(triangles, a!, b!, c!, d!, FLOOR);
  const ring = [a!, b!, c!, d!];
  ring.forEach((low, index) => {
    const next = ring[(index + 1) % 4]!;
    quad(
      triangles,
      low,
      next,
      { ...next, y: y + WALL_HEIGHT },
      { ...low, y: y + WALL_HEIGHT },
      WALLS[index]!,
    );
  });
  const lift = y + 0.002;
  for (let step = -ROOM_HALF; step <= ROOM_HALF + 1e-6; step += 0.5) {
    const along = (f: number, r: number) => ({
      x: room.center.x + room.forward.x * f + room.right.x * r,
      y: lift,
      z: room.center.z + room.forward.z * f + room.right.z * r,
    });
    line(lines, along(step, -ROOM_HALF), along(step, ROOM_HALF), GRID);
    line(lines, along(-ROOM_HALF, step), along(ROOM_HALF, step), GRID);
  }
  for (const cube of room.cubes) {
    const spot = destination(cube);
    const colour = cube.id === target ? RING_TARGET : RING;
    const segments = 24;
    for (let i = 0; i < segments; i++) {
      const at = (k: number) => ({
        x: spot.x + Math.cos((k / segments) * Math.PI * 2) * 0.18,
        y: lift + 0.002,
        z: spot.z + Math.sin((k / segments) * Math.PI * 2) * 0.18,
      });
      line(lines, at(i), at(i + 1), colour);
    }
    box(
      triangles,
      { x: cube.x, y: y + CUBE_SIZE / 2, z: cube.z },
      CUBE_SIZE / 2,
      cube.id === held ? HELD : cube.id === target ? TARGET : CUBE,
    );
  }
  return { triangles, lines };
}

export function rayLines(from: Point3, to: Point3): number[] {
  const lines: number[] = [];
  line(lines, from, to, RAY);
  return lines;
}
