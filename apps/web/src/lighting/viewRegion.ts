import { Frustum, Matrix4, type Camera } from 'three';

export type Point = readonly [number, number, number];

export interface HalfSpace {
  normal: Point;
  constant: number;
}

const ON_PLANE = 1e-9;
const SAME_POINT = 1e-9;

const dot = (a: Point, b: Point) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a: Point, b: Point): Point => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Point, b: Point): Point => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const along = (h: HalfSpace, p: Point) => dot(h.normal, p) + h.constant;
const near = (a: Point, b: Point) =>
  Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) < SAME_POINT;

const FACES = [
  [0, 1, 3, 2],
  [4, 5, 7, 6],
  [0, 1, 5, 4],
  [2, 3, 7, 6],
  [0, 2, 6, 4],
  [1, 3, 7, 5],
] as const;

export function boxFaces(min: Point, max: Point): Point[][] {
  const corner = (i: number): Point => [
    i & 1 ? max[0] : min[0],
    i & 2 ? max[1] : min[1],
    i & 4 ? max[2] : min[2],
  ];
  return FACES.map((face) => face.map(corner));
}

function closes(points: readonly Point[]): boolean {
  const first = points[0];
  const last = points.at(-1);
  return points.length > 1 && first !== undefined && last !== undefined && near(first, last);
}

function withoutRepeats(points: Point[]): Point[] {
  const kept: Point[] = [];
  for (const p of points) {
    const last = kept.at(-1);
    if (last === undefined || !near(p, last)) kept.push(p);
  }
  while (closes(kept)) kept.pop();
  return kept;
}

function crossing(a: Point, b: Point, da: number, db: number): Point | undefined {
  if (!((da < -ON_PLANE && db > ON_PLANE) || (da > ON_PLANE && db < -ON_PLANE))) return undefined;
  const t = da / (da - db);
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function capOf(points: Point[], normal: Point): Point[] {
  const centre: Point = [
    points.reduce((s, p) => s + p[0], 0) / points.length,
    points.reduce((s, p) => s + p[1], 0) / points.length,
    points.reduce((s, p) => s + p[2], 0) / points.length,
  ];
  const seed: Point = Math.abs(normal[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
  const u = cross(normal, seed);
  const v = cross(normal, u);
  const angle = (p: Point) => {
    const d = sub(p, centre);
    return Math.atan2(dot(d, v), dot(d, u));
  };
  return withoutRepeats([...points].sort((a, b) => angle(a) - angle(b)));
}

export function clipPolyhedron(faces: readonly Point[][], planes: readonly HalfSpace[]): Point[][] {
  let current: Point[][] = faces.map((f) => [...f]);
  for (const plane of planes) {
    const next: Point[][] = [];
    const cut: Point[] = [];
    for (const face of current) {
      const kept: Point[] = [];
      face.forEach((a, i) => {
        const b = face[(i + 1) % face.length] ?? a;
        const da = along(plane, a);
        if (da >= -ON_PLANE) kept.push(a);
        if (Math.abs(da) <= ON_PLANE) cut.push(a);
        const p = crossing(a, b, da, along(plane, b));
        if (p) kept.push(p);
        if (p) cut.push(p);
      });
      const polygon = withoutRepeats(kept);
      if (polygon.length >= 3) next.push(polygon);
    }
    if (cut.length >= 3) {
      const cap = capOf(cut, plane.normal);
      if (cap.length >= 3) next.push(cap);
    }
    current = next;
    if (current.length === 0) break;
  }
  return current;
}

function sidePlane(apex: Point, a: Point, b: Point, corners: readonly Point[]) {
  const n = cross(sub(a, apex), sub(b, apex));
  const length = Math.hypot(n[0], n[1], n[2]);
  if (length < 1e-12) return undefined;
  const normal: Point = [n[0] / length, n[1] / length, n[2] / length];
  const sides = corners.map((c) => dot(normal, sub(c, apex)));
  const above = sides.some((side) => side > 1e-7);
  const below = sides.some((side) => side < -1e-7);
  if (above === below) return undefined;
  const facing: Point = below ? [-normal[0], -normal[1], -normal[2]] : normal;
  return { normal: facing, constant: -dot(facing, apex) };
}

export function conePlanes(apex: Point, corners: readonly Point[]): HalfSpace[] {
  return corners.flatMap((a, i) =>
    corners.slice(i + 1).flatMap((b) => sidePlane(apex, a, b, corners) ?? []),
  );
}

const frustum = new Frustum();
const viewProjection = new Matrix4();

export function viewPlanes(camera: Camera): HalfSpace[] {
  viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  frustum.setFromProjectionMatrix(viewProjection, camera.coordinateSystem);
  return frustum.planes.map((p) => ({
    normal: [p.normal.x, p.normal.y, p.normal.z],
    constant: p.constant,
  }));
}

export const outsideOf = (planes: readonly HalfSpace[], points: readonly Point[]): boolean =>
  planes.some((plane) => points.every((p) => along(plane, p) < 0));
