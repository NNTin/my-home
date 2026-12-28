import type { DimensionSource, Point, Polygon, Wall } from './home-model';
import { add, dot, length, scale, sub, type Vec2 } from './plan-maths';

export const SLACK_M = 0.02;
export const SAME_M = 0.0005;

export interface Provenance {
  source: Exclude<DimensionSource, 'geodata'>;
  note?: string | undefined;
}

export const vec = (point: Point): Vec2 => [point.x.value, point.z.value];
export const mm = (metres: number) => Math.round(metres * 1000) / 1000;

export function dimensionOf(value: number, { source, note }: Provenance) {
  return note === undefined ? { value: mm(value), source } : { value: mm(value), source, note };
}

export function movePoint(point: Point, shift: Vec2, provenance: Provenance): Point {
  const [x, z] = add(vec(point), shift);
  const sameX = Math.abs(x - point.x.value) < SAME_M;
  const sameZ = Math.abs(z - point.z.value) < SAME_M;
  if (sameX && sameZ) return point;
  return {
    x: sameX ? point.x : dimensionOf(x, provenance),
    z: sameZ ? point.z : dimensionOf(z, provenance),
  };
}

export interface WallAxes {
  start: Vec2;
  end: Vec2;
  along: Vec2;
  normal: Vec2;
  length: number;
}

export function axesOf(wall: Pick<Wall, 'start' | 'end'>): WallAxes {
  const start = vec(wall.start);
  const end = vec(wall.end);
  const run = sub(end, start);
  const metres = length(run);
  const along = scale(run, 1 / (metres || 1));
  return { start, end, along, normal: [-along[1], along[0]], length: metres };
}

export function placeOnWall(point: Vec2, wall: Wall) {
  const axes = axesOf(wall);
  const relative = sub(point, axes.start);
  return { along: dot(relative, axes.along), across: dot(relative, axes.normal), axes };
}

export function onWall(point: Vec2, wall: Wall, reach = SLACK_M) {
  const { along, across, axes } = placeOnWall(point, wall);
  return (
    Math.abs(across) <= wall.thickness.value / 2 + SLACK_M &&
    along >= -reach &&
    along <= axes.length + reach
  );
}

export const outsideWall = (point: Vec2, wall: Wall) =>
  Math.abs(placeOnWall(point, wall).across) - wall.thickness.value / 2;

export const parallelWalls = (a: Wall, b: Wall) =>
  Math.abs(dot(axesOf(a).normal, axesOf(b).along)) <= 0.02;

export const samePoint = (a: Vec2, b: Vec2) => length(sub(a, b)) <= SLACK_M;

function collinear(a: Wall, b: Wall) {
  const axes = axesOf(a);
  const other = axesOf(b);
  if (Math.abs(dot(axes.normal, other.along)) > 0.02) return false;
  return [other.start, other.end].every(
    (point) => Math.abs(dot(sub(point, axes.start), axes.normal)) <= 0.01,
  );
}

const joined = (a: Wall, b: Wall) =>
  [vec(a.start), vec(a.end)].some((p) => [vec(b.start), vec(b.end)].some((q) => samePoint(p, q)));

export const sameLine = (a: Wall, b: Wall) =>
  a.levelId === b.levelId && a.kind === b.kind && joined(a, b) && collinear(a, b);

export function wallLine(walls: readonly Wall[], wall: Wall): Wall[] {
  const line = [wall];
  const seen = new Set([wall.id]);
  for (let i = 0; i < line.length; i += 1) {
    const current = line[i];
    if (!current) break;
    for (const other of walls) {
      if (seen.has(other.id) || other.kind !== wall.kind) continue;
      if (!joined(current, other) || !collinear(wall, other)) continue;
      seen.add(other.id);
      line.push(other);
    }
  }
  return line;
}

export function railShift(direction: Vec2, normal: Vec2, by: number): Vec2 | undefined {
  const across = dot(direction, normal);
  return Math.abs(across) < 0.2 ? undefined : scale(direction, by / across);
}

export function outlineWinding(points: readonly Vec2[]) {
  let area = 0;
  points.forEach((point, index) => {
    const next = points[(index + 1) % points.length] ?? point;
    area += point[0] * next[1] - next[0] * point[1];
  });
  return Math.sign(area);
}

export function overlapAlong(a: Vec2, b: Vec2, wall: Wall) {
  const run = sub(b, a);
  const direction = scale(run, 1 / (length(run) || 1));
  const axes = axesOf(wall);
  if (Math.abs(dot(direction, axes.normal)) > 0.02) return 0;
  const ends = [a, b].map((p) => placeOnWall(p, wall));
  if (ends.some(({ across }) => Math.abs(across) > wall.thickness.value / 2 + SLACK_M)) return 0;
  const from = Math.min(...ends.map(({ along }) => along));
  const to = Math.max(...ends.map(({ along }) => along));
  return Math.max(0, Math.min(to, axes.length) - Math.max(from, 0));
}

export const alongWalls = (a: Vec2, b: Vec2, walls: readonly Wall[]) =>
  walls.some((wall) => overlapAlong(a, b, wall) > SLACK_M);

type Pair = [number, number];
const cross = (a: Pair, b: Pair, c: Pair) =>
  (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
const separates = (a: number, b: number, c: number, d: number) =>
  Math.max(a, b) < Math.min(c, d) || Math.max(c, d) < Math.min(a, b);

function intersects(a: Pair, b: Pair, c: Pair, d: Pair) {
  return (
    !separates(a[0], b[0], c[0], d[0]) &&
    !separates(a[1], b[1], c[1], d[1]) &&
    cross(a, b, c) * cross(a, b, d) <= 0 &&
    cross(c, d, a) * cross(c, d, b) <= 0
  );
}

export function validRoomOutline(outline: Polygon) {
  const points = outline.map(({ x, z }): Pair => [x.value, z.value]);
  const first = points[0];
  if (!first || points.length > 1000) return false;
  const next = [...points.slice(1), first];
  const edges = points.map((a, i) => [a, next[i] ?? first] as const);
  const twiceArea = edges.reduce((total, [a, b]) => total + cross(first, a, b), 0);
  return (
    Math.abs(twiceArea) > 1e-8 &&
    edges.every(
      ([a, b], i) =>
        (a[0] !== b[0] || a[1] !== b[1]) &&
        !edges.some(
          ([c, d], j) => j > i + 1 && (i > 0 || j < edges.length - 1) && intersects(a, b, c, d),
        ),
    )
  );
}
