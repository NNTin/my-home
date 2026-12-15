import { Matrix4, PerspectiveCamera, Ray, Vector3, Box3 } from 'three';
import { describe, expect, it } from 'vitest';
import { toHome } from '../frame';
import type { DepthSampler } from '../points';
import { placeBox, type PictureFrame, type Placed } from './position';
import type { Box } from './types';

const PLAN = { yaw: 0.6, tx: 12, tz: -4, ty: 0 };
const FLOOR = 0.1;

function phone(pitchDeg: number) {
  const made = new PerspectiveCamera(60, 9 / 19.5, 0.05, 50);
  made.position.set(0, FLOOR + 1.4, 0);
  made.rotation.set((-pitchDeg * Math.PI) / 180, 0, 0, 'YXZ');
  made.updateMatrixWorld(true);
  made.updateProjectionMatrix();
  return made;
}

interface Scene {
  solids: Box3[];
  wallZ: number;
}

function sampler(camera: PerspectiveCamera, { solids, wallZ }: Scene): DepthSampler {
  const inverse = new Matrix4().copy(camera.projectionMatrix).invert();
  const forward = new Vector3(0, 0, -1).transformDirection(camera.matrixWorld);
  return {
    width: 160,
    height: 90,
    depthAt(u, v) {
      const direction = new Vector3(2 * u - 1, 1 - 2 * v, -1)
        .applyMatrix4(inverse)
        .normalize()
        .transformDirection(camera.matrixWorld);
      const ray = new Ray(camera.position.clone(), direction);
      const hits = solids.flatMap((solid) => ray.intersectBox(solid, new Vector3()) ?? []);
      if (direction.y < 0)
        hits.push(ray.at((FLOOR - camera.position.y) / direction.y, new Vector3()));
      if (direction.z < 0)
        hits.push(ray.at((wallZ - camera.position.z) / direction.z, new Vector3()));
      const nearest = hits
        .map((hit) => hit.clone().sub(camera.position))
        .sort((a, b) => a.length() - b.length())[0];
      return nearest ? nearest.dot(forward) : null;
    },
  };
}

function boxOf(camera: PerspectiveCamera, solid: Box3): Box {
  const us: number[] = [];
  const vs: number[] = [];
  for (const x of [solid.min.x, solid.max.x])
    for (const y of [solid.min.y, solid.max.y])
      for (const z of [solid.min.z, solid.max.z]) {
        const seen = new Vector3(x, y, z).project(camera);
        us.push((seen.x + 1) / 2);
        vs.push((1 - seen.y) / 2);
      }
  const left = Math.min(...us);
  const top = Math.min(...vs);
  return [left, top, Math.max(...us) - left, Math.max(...vs) - top];
}

const solid = (x: number, z: number, from: number, to: number, size = 0.4) =>
  new Box3(
    new Vector3(x - size / 2, FLOOR + from, z - size / 2),
    new Vector3(x + size / 2, FLOOR + to, z + size / 2),
  );

const frameOf = (camera: PerspectiveCamera, depth: DepthSampler | null): PictureFrame => ({
  projection: camera.projectionMatrix.elements,
  transform: camera.matrixWorld.elements,
  floorY: FLOOR,
  plan: PLAN,
  depth,
});

function off(placed: Placed | null, x: number, z: number) {
  if (!placed) throw new Error('no place');
  const truth = toHome(PLAN, x, FLOOR, z);
  return Math.hypot(placed.x - truth.x, placed.z - truth.z);
}

describe('where an object of the picture stands in the home', () => {
  it('is read from the depth inside its box, not from the floor or the wall around it', () => {
    const camera = phone(25);
    const cat = solid(0.3, -2, 0, 0.25);
    const placed = placeBox(
      boxOf(camera, cat),
      frameOf(camera, sampler(camera, { solids: [cat], wallZ: -4 })),
    );
    expect(placed).toMatchObject({ how: 'depth', raised: false });
    expect(off(placed, 0.3, -2)).toBeLessThan(0.25);
    expect(placed?.rangeM).toBeGreaterThan(1.7);
    expect(placed?.rangeM).toBeLessThan(2.2);
  });

  it('falls back to the floor under the box when the frame has no depth', () => {
    const camera = phone(25);
    const cat = solid(0.3, -2, 0, 0.25);
    const placed = placeBox(boxOf(camera, cat), frameOf(camera, null));
    expect(placed).toMatchObject({ how: 'floor', raised: false });
    expect(off(placed, 0.3, -2)).toBeLessThan(0.45);
  });

  it('places an animal that lies on furniture by its depth and says it is off the floor', () => {
    const camera = phone(15);
    const sofa = solid(0, -2.2, 0, 0.45, 0.9);
    const cat = solid(0, -2.2, 0.45, 0.7);
    const scene = { solids: [sofa, cat], wallZ: -4 };
    const placed = placeBox(boxOf(camera, cat), frameOf(camera, sampler(camera, scene)));
    expect(placed).toMatchObject({ how: 'depth', raised: true });
    expect(off(placed, 0, -2.2)).toBeLessThan(0.3);
  });

  it('does not believe a depth that lies behind the floor under the box', () => {
    const camera = phone(25);
    const cat = solid(0.3, -2, 0, 0.25);
    const far: DepthSampler = { width: 160, height: 90, depthAt: () => 5.5 };
    const placed = placeBox(boxOf(camera, cat), frameOf(camera, far));
    expect(placed).toMatchObject({ how: 'floor' });
    expect(off(placed, 0.3, -2)).toBeLessThan(0.45);
  });

  it('takes no floor point from a box the detector’s square cut off below', () => {
    const camera = phone(25);
    const cat = solid(0.3, -2, 0, 0.25);
    const box = boxOf(camera, cat);
    expect(placeBox(box, frameOf(camera, null), true)).toBeNull();
    const far: DepthSampler = { width: 160, height: 90, depthAt: () => 5.5 };
    expect(placeBox(box, frameOf(camera, far), true)).toBeNull();
    const seen = placeBox(
      box,
      frameOf(camera, sampler(camera, { solids: [cat], wallZ: -4 })),
      true,
    );
    expect(seen).toMatchObject({ how: 'depth', raised: false });
    expect(off(seen, 0.3, -2)).toBeLessThan(0.25);
  });

  it('gives no place to a box cut by the picture’s edge when no depth helps', () => {
    const camera = phone(25);
    expect(placeBox([0.3, 0.6, 0.4, 0.4], frameOf(camera, null))).toBeNull();
    const high = phone(-20);
    expect(placeBox([0.3, 0.2, 0.3, 0.3], frameOf(high, null))).toBeNull();
  });
});
