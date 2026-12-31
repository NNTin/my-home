import {
  BufferAttribute,
  BufferGeometry,
  Mesh,
  OrthographicCamera,
  PerspectiveCamera,
  Camera,
} from 'three';
import { describe, expect, it } from 'vitest';
import {
  afterFarDraw,
  beforeFarDraw,
  drawFarWhenSmall,
  FAR_HOOKS,
  drawnFar,
  FAR_BELOW_PX,
  farChosen,
  farDetailOf,
  farFor,
  NEAR_ABOVE_PX,
  pixelsPerMetre,
  setFarDetail,
} from './farDetail';

const HEIGHT = 800;

function block(error = 0.01) {
  const geometry = new BufferGeometry();
  geometry.setAttribute(
    'position',
    new BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1]), 3),
  );
  const near = new BufferAttribute(new Uint16Array([0, 1, 2, 0, 2, 3, 0, 3, 1, 1, 3, 2]), 1);
  const far = new BufferAttribute(new Uint16Array([0, 1, 2]), 1);
  geometry.setIndex(near);
  setFarDetail(geometry, { index: far, error, triangles: 1 });
  return { geometry, near, far };
}

const lookingFrom = (distance: number) => {
  const camera = new PerspectiveCamera(45, 1.6);
  camera.position.set(0, 0, distance + 1);
  camera.updateMatrixWorld();
  return camera;
};

const focal = HEIGHT / (2 * Math.tan(Math.PI / 8));

describe('a far mesh chosen by its size on screen', () => {
  it('draws the full mesh above half a pixel of error, the light one below, with a band between', () => {
    expect(farChosen(NEAR_ABOVE_PX + 0.01)).toBe(false);
    expect(farChosen(FAR_BELOW_PX - 0.01)).toBe(true);
    const between = (FAR_BELOW_PX + NEAR_ABOVE_PX) / 2;
    expect(farChosen(between, false)).toBe(false);
    expect(farChosen(between, true)).toBe(true);
    expect(farChosen(NEAR_ABOVE_PX, true)).toBe(false);
    expect(NEAR_ABOVE_PX).toBeLessThanOrEqual(0.5);
    expect(FAR_BELOW_PX).toBeLessThan(NEAR_ABOVE_PX);
  });

  it('measures pixels per metre at a distance, and for an orthographic camera without one', () => {
    const camera = lookingFrom(10);
    expect(pixelsPerMetre(camera, HEIGHT, 10)).toBeCloseTo(focal / 10);
    camera.zoom = 2;
    expect(pixelsPerMetre(camera, HEIGHT, 10)).toBeCloseTo((2 * focal) / 10);
    expect(pixelsPerMetre(camera, HEIGHT, 0)).toBe(Infinity);
    const plan = new OrthographicCamera(-5, 5, 4, -4);
    expect(pixelsPerMetre(plan, HEIGHT, 123)).toBeCloseTo(HEIGHT / 8);
    expect(pixelsPerMetre(new Camera(), HEIGHT, 10)).toBe(Infinity);
  });

  it('switches at the distance where the error is a pixel’s share, without flicker as the camera rocks', () => {
    const { geometry } = block(0.01);
    const mesh = new Mesh(geometry);
    mesh.updateMatrixWorld();
    const farAt = (0.01 * focal) / FAR_BELOW_PX;
    const nearAt = (0.01 * focal) / NEAR_ABOVE_PX;
    expect(farFor(mesh, geometry, lookingFrom(farAt * 1.01), HEIGHT)).toBe(true);
    expect(farFor(mesh, geometry, lookingFrom(farAt * 0.99), HEIGHT)).toBe(false);
    for (const wasFar of [true, false])
      expect(farFor(mesh, geometry, lookingFrom((farAt + nearAt) / 2), HEIGHT, wasFar)).toBe(
        wasFar,
      );
    expect(farFor(mesh, geometry, lookingFrom(nearAt * 0.99), HEIGHT, true)).toBe(false);
    expect(farFor(mesh, geometry, lookingFrom(0.5), HEIGHT)).toBe(false);
    expect(farFor(mesh, new BufferGeometry(), lookingFrom(1e6), HEIGHT)).toBe(false);
  });

  it('measures from the nearest point of the mesh where it is placed', () => {
    const { geometry } = block(0.01);
    const mesh = new Mesh(geometry);
    const farAt = (0.01 * focal) / FAR_BELOW_PX;
    const camera = lookingFrom(farAt * 1.2);
    mesh.position.z = farAt * 0.5;
    mesh.updateMatrixWorld();
    expect(farFor(mesh, geometry, camera, HEIGHT)).toBe(false);
  });

  it('draws the far index only during its own draw, and the full one in a shadow pass and for everyone else', () => {
    const { geometry, near, far } = block(0.01);
    const mesh = new Mesh(geometry);
    drawFarWhenSmall(mesh);
    drawFarWhenSmall(null);
    expect(mesh.onBeforeRender).toBe(FAR_HOOKS.onBeforeRender);
    expect(mesh.onAfterRender).toBe(FAR_HOOKS.onAfterRender);
    mesh.updateMatrixWorld();
    const draw = (camera: Camera) => {
      beforeFarDraw(mesh, geometry, camera, HEIGHT);
      const drawn = geometry.index;
      afterFarDraw(geometry);
      return drawn;
    };
    expect(draw(lookingFrom(1e4))).toBe(far);
    expect(drawnFar(mesh)).toBe(true);
    expect(geometry.index).toBe(near);
    expect(draw(lookingFrom(1))).toBe(near);
    expect(drawnFar(mesh)).toBe(false);
    expect(geometry.index).toBe(near);
    const plain = new BufferGeometry();
    beforeFarDraw(new Mesh(plain), plain, lookingFrom(1e4), HEIGHT);
    expect(plain.index).toBeNull();
    afterFarDraw(plain);
    expect(plain.index).toBeNull();
  });

  it('frees the far index with its geometry', () => {
    const { geometry, far } = block();
    const freed: unknown[] = [];
    geometry.addEventListener('dispose', () => freed.push(...Object.values(geometry.attributes)));
    expect(farDetailOf(geometry)?.index).toBe(far);
    geometry.dispose();
    expect(freed).toContain(far);
  });
});
