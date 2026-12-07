import type { DimensionSource, Point, Wall } from './home-model';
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

export function wallLine(walls: readonly Wall[], wall: Wall): Wall[] {
  const line = [wall];
  const seen = new Set([wall.id]);
  for (let i = 0; i < line.length; i += 1) {
    const current = line[i];
    if (!current) break;
    for (const other of walls) {
      if (seen.has(other.id) || !joined(current, other) || !collinear(wall, other)) continue;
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

export function alongWalls(a: Vec2, b: Vec2, walls: readonly Wall[]) {
  const run = sub(b, a);
  const direction = scale(run, 1 / (length(run) || 1));
  return walls.some((wall) => {
    const axes = axesOf(wall);
    if (Math.abs(dot(direction, axes.normal)) > 0.02) return false;
    const ends = [a, b].map((p) => placeOnWall(p, wall));
    if (ends.some(({ across }) => Math.abs(across) > wall.thickness.value / 2 + SLACK_M))
      return false;
    const from = Math.min(...ends.map(({ along }) => along));
    const to = Math.max(...ends.map(({ along }) => along));
    return Math.min(to, axes.length) - Math.max(from, 0) > SLACK_M;
  });
}
