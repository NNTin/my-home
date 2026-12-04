import { Matrix4, PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { onFloor, pick, pointAt, viewRay } from './geometry';

function camera() {
  const view = new PerspectiveCamera(60, 0.46, 0.1, 100);
  view.position.set(0.3, 1.4, 0.2);
  view.rotation.set(-0.4, 0.5, 0.1, 'YXZ');
  view.updateMatrixWorld();
  return view;
}

const lens = new PerspectiveCamera(60, 0.46, 0.1, 100);
const projection = lens.projectionMatrix.elements;
const looking = (x: number, y: number, z: number, tx: number, ty: number, tz: number) =>
  new Matrix4()
    .lookAt(new Vector3(x, y, z), new Vector3(tx, ty, tz), new Vector3(0, 1, 0))
    .setPosition(x, y, z).elements;

const imagePoint = (view: PerspectiveCamera, world: Vector3) => {
  const ndc = world.clone().project(view);
  return { u: (ndc.x + 1) / 2, v: (1 - ndc.y) / 2 };
};

describe('the ray through an image point', () => {
  it('passes through the world point that projects there', () => {
    const view = camera();
    for (const world of [new Vector3(0.5, 0.2, -1.5), new Vector3(-0.4, 1, -0.8)]) {
      const { u, v } = imagePoint(view, world);
      const ray = viewRay(u, v, view.projectionMatrix.elements, view.matrixWorld.elements);
      expect(ray.origin.distanceTo(view.position)).toBeLessThan(1e-9);
      expect(ray.distanceToPoint(world)).toBeLessThan(1e-6);
    }
  });

  it('points along the view at the image centre', () => {
    const view = camera();
    const ray = viewRay(0.5, 0.5, view.projectionMatrix.elements, view.matrixWorld.elements);
    expect(ray.direction.angleTo(view.getWorldDirection(new Vector3()))).toBeLessThan(1e-9);
    expect(pointAt(ray, 2).distanceTo(view.position)).toBeCloseTo(2);
  });
});

describe('picking and the floor', () => {
  const items = [
    { id: 0, x: 0, y: 0.15, z: -2, half: 0.15 },
    { id: 1, x: 0, y: 0.15, z: -1, half: 0.15 },
    { id: 2, x: 1, y: 0.15, z: -1, half: 0.15 },
  ];

  it('picks the nearest item the ray hits', () => {
    const ray = viewRay(0.5, 0.5, projection, looking(0, 0.15, 0.5, 0, 0.15, -2));
    expect(pick(ray, items)).toBe(1);
  });

  it('picks nothing when the ray misses', () => {
    const ray = viewRay(0.5, 0.5, projection, looking(0, 1.4, 0, 3, 0.15, -3));
    expect(pick(ray, items)).toBeNull();
  });

  it('meets the floor ahead, never behind or above', () => {
    const down = viewRay(0.5, 0.5, projection, looking(0, 1.4, 0, 0, 0, -2));
    const floor = onFloor(down, 0);
    expect(floor?.x).toBeCloseTo(0);
    expect(floor?.z).toBeCloseTo(-2);
    const up = viewRay(0.5, 0.5, projection, looking(0, 1.4, 0, 0, 3, -2));
    expect(onFloor(up, 0)).toBeNull();
  });
});
