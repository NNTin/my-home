import { Box3, PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import {
  boxFaces,
  clipPolyhedron,
  conePlanes,
  outsideOf,
  viewPlanes,
  type HalfSpace,
  type Point,
} from './viewRegion';

const along = (h: HalfSpace, p: Point) =>
  h.normal[0] * p[0] + h.normal[1] * p[1] + h.normal[2] * p[2] + h.constant;
const inside = (planes: readonly HalfSpace[], p: Point, slack = 1e-9) =>
  planes.every((h) => along(h, p) >= -slack);

function half(normal: Point, through: Point): HalfSpace {
  const length = Math.hypot(...normal);
  const n: Point = [normal[0] / length, normal[1] / length, normal[2] / length];
  return { normal: n, constant: -(n[0] * through[0] + n[1] * through[1] + n[2] * through[2]) };
}

const bounds = (points: readonly Point[]) =>
  new Box3().setFromPoints(points.map((p) => new Vector3(...p)));

const between = (a: Point, b: Point, t: number): Point => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

const WINDOW: Point[] = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => [
  i & 1 ? 1 : -1,
  i & 2 ? 2 : 1,
  i & 4 ? -4 : -4.3,
]);
const EYE: Point = [0, 1.5, 2];

describe('the part of a box the half-spaces hold', () => {
  it('has the corners and the cuts of that part, and no point outside it', () => {
    const min: Point = [0, 0, 0];
    const max: Point = [2, 1, 2];
    const planes = [
      half([1, 1, 0], [0.5, 0, 0]),
      half([0, -1, 1], [0, 0.6, 0]),
      half([-1, 0.3, -1], [1.5, 0, 1.5]),
    ];
    const vertices = clipPolyhedron(boxFaces(min, max), planes).flat();
    const box = bounds([min, max]).expandByScalar(1e-9);
    for (const v of vertices) {
      expect(inside(planes, v)).toBe(true);
      expect(box.containsPoint(new Vector3(...v))).toBe(true);
    }
    const step = 1 / 40;
    const held: Point[] = [];
    for (let i = 0; i <= 80; i++)
      for (let j = 0; j <= 40; j++)
        for (let k = 0; k <= 80; k++) {
          const p: Point = [i * step, j * step, k * step];
          if (inside(planes, p)) held.push(p);
        }
    const exact = bounds(held);
    const clipped = bounds(vertices);
    expect(clipped.containsBox(exact.clone().expandByScalar(-1e-9))).toBe(true);
    expect(exact.clone().expandByScalar(step).containsBox(clipped)).toBe(true);
  });

  it('closes a cut with a face through every crossing', () => {
    const plane = half([-1, -1, -1], [0.5, 0.5, 0.5]);
    const faces = clipPolyhedron(boxFaces([0, 0, 0], [1, 1, 1]), [plane]);
    const cap = faces.find((f) => f.every((p) => Math.abs(along(plane, p)) < 1e-9));
    expect(cap).toHaveLength(6);
  });

  it('is nothing when a half-space holds none of the box, and the box when it holds all', () => {
    const box = boxFaces([0, 0, 0], [1, 1, 1]);
    expect(clipPolyhedron(box, [half([1, 0, 0], [2, 0, 0])])).toEqual([]);
    const all = clipPolyhedron(box, [half([1, 0, 0], [-1, 0, 0])]);
    expect(all).toHaveLength(6);
    expect(
      bounds(all.flat()).equals(
        bounds([
          [0, 0, 0],
          [1, 1, 1],
        ]),
      ),
    ).toBe(true);
  });
});

describe('the cone from an eye through an opening', () => {
  it('holds every point seen through the opening, beyond it too, and none beside it', () => {
    const cone = conePlanes(EYE, WINDOW);
    const middle: Point = [0, 1.5, -4.15];
    for (const t of [0.5, 1, 3, 10]) expect(inside(cone, between(EYE, middle, t))).toBe(true);
    for (const corner of WINDOW) expect(inside(cone, corner, 1e-7)).toBe(true);
    expect(inside(cone, between(EYE, [1.5, 1.5, -4.15], 3))).toBe(false);
    expect(inside(cone, between(EYE, [0, 2.6, -4.15], 3))).toBe(false);
    expect(inside(cone, between(EYE, middle, -1))).toBe(false);
  });

  it('is every direction for an eye inside the opening', () => {
    expect(conePlanes([0, 1.5, -4.15], WINDOW)).toEqual([]);
  });
});

describe('the camera’s frustum as half-spaces', () => {
  const camera = new PerspectiveCamera(60, 1, 0.1, 100);
  camera.position.set(0, 0, 5);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();

  it('holds what is in front of the camera, within its angle and range', () => {
    const planes = viewPlanes(camera);
    expect(planes).toHaveLength(6);
    expect(inside(planes, [0, 0, 0])).toBe(true);
    expect(inside(planes, [2, 2, 0])).toBe(true);
    expect(inside(planes, [0, 0, 6])).toBe(false);
    expect(inside(planes, [4, 0, 0])).toBe(false);
    expect(inside(planes, [0, 0, -200])).toBe(false);
  });

  it('tells when points lie all outside one of them', () => {
    const planes = viewPlanes(camera);
    expect(
      outsideOf(planes, [
        [0, 0, 6],
        [1, 1, 7],
      ]),
    ).toBe(true);
    expect(
      outsideOf(planes, [
        [0, 0, 6],
        [0, 0, 0],
      ]),
    ).toBe(false);
    expect(
      outsideOf(planes, [
        [-4, 0, 0],
        [4, 0, 0],
      ]),
    ).toBe(false);
  });
});
