import { Matrix4, PerspectiveCamera, Ray, Vector3, Box3 } from 'three';
import { describe, expect, it } from 'vitest';
import { toHome } from '../frame';
import type { DepthSampler } from '../points';
import { placeBox, type PictureFrame, type Placed } from './position';
import { ObjectTracking } from './tracking';
import type { Box } from './types';

const PLAN = { yaw: 0.6, tx: 12, tz: -4, ty: 0 };
const FLOOR = 0.1;
const SEAT = 0.45;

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
    expect(placed).toMatchObject({ how: 'depth', raised: false, heightM: 0 });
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

  it.each([10, 20, 30])(
    'measures the height of the seat a cat sits on, seen %i° down, even with its box cut off below',
    (pitch) => {
      const camera = phone(pitch);
      const chair = solid(0, -1.8, 0, SEAT, 0.45);
      const cat = solid(0, -1.8, SEAT, SEAT + 0.35, 0.35);
      const frame = frameOf(camera, sampler(camera, { solids: [chair, cat], wallZ: -4 }));
      for (const cut of [false, true]) {
        const placed = placeBox(boxOf(camera, cat), frame, cut);
        expect(placed).toMatchObject({ how: 'depth', raised: true });
        expect(placed?.heightM).toBeGreaterThan(SEAT - 0.05);
        expect(placed?.heightM).toBeLessThan(SEAT + 0.15);
        expect(off(placed, 0, -1.8)).toBeLessThan(0.3);
      }
    },
  );
});

describe('a cat seen on a chair, from the picture to its published marker', () => {
  it('keeps the seat’s height in the recorded place and publishes the cat on it', () => {
    const camera = phone(20);
    const chair = solid(0, -1.8, 0, SEAT, 0.45);
    const cat = solid(0, -1.8, SEAT, SEAT + 0.35, 0.35);
    const frame = frameOf(camera, sampler(camera, { solids: [chair, cat], wallZ: -4 }));
    const found = { name: 'cat', score: 0.8, box: boxOf(camera, cat) };
    const tracking = new ObjectTracking();
    let t = 0;
    let answered = tracking.answer(t, [found], frame);
    for (; t < 1000; t += 200) answered = tracking.answer(t, [found], frame);
    expect(answered[0]?.at).toMatchObject({ how: 'depth', raised: true });
    const height = answered[0]?.at?.heightM ?? 0;
    expect(height).toBeGreaterThan(SEAT - 0.05);
    expect(height).toBeLessThan(SEAT + 0.15);
    const floor = { y: -2.6, levelId: 'souterrain' };
    const [marker] = tracking.readings(t, floor);
    expect(marker?.pose.position.y).toBeCloseTo(floor.y + height, 2);

    const under = toHome(PLAN, 0, FLOOR, -1.8);
    const square = (half: number): [number, number][] => [
      [under.x - half, under.z - half],
      [under.x + half, under.z - half],
      [under.x + half, under.z + half],
      [under.x - half, under.z + half],
    ];
    const snapping = new ObjectTracking(false, [{ polygon: square(0.25), top: SEAT }]);
    const [onSeat] = snapping.answer(0, [found], frame);
    expect(onSeat?.at?.heightM).toBe(SEAT);
    const elsewhere = new ObjectTracking(false, [
      { polygon: square(0.25).map(([x, z]) => [x + 2, z] as [number, number]), top: SEAT },
    ]);
    expect(elsewhere.answer(0, [found], frame)[0]?.at?.heightM).toBe(height);

    const onFloor = solid(0.3, -2, 0, 0.25);
    const below = frameOf(camera, sampler(camera, { solids: [onFloor], wallZ: -4 }));
    const down = { name: 'cat', score: 0.8, box: boxOf(camera, onFloor) };
    const [placed] = tracking.answer(t + 200, [down], below);
    expect(placed?.at).not.toHaveProperty('heightM');
    expect(tracking.readings(t + 200, floor)[0]?.pose.position.y).toBe(floor.y);
  });
});

describe('a person seen from the waist up', () => {
  it('stays on the floor, however high the nearest depth is', () => {
    const camera = phone(20);
    const table = solid(0, -1.8, 0, 0.75, 0.8);
    const body = solid(0, -1.8, 0.75, 1.6, 0.4);
    const frame = frameOf(camera, sampler(camera, { solids: [table, body], wallZ: -4 }));
    const found = { name: 'person', score: 0.8, box: boxOf(camera, body) };
    expect(placeBox(found.box, frame)).toMatchObject({ raised: true });
    const tracking = new ObjectTracking(true, [
      {
        polygon: [
          [-5, -5],
          [5, -5],
          [5, 5],
          [-5, 5],
        ],
        top: 0.75,
      },
    ]);
    let t = 0;
    for (; t <= 1000; t += 200) tracking.answer(t, [found], frame);
    const floor = { y: -2.6, levelId: 'souterrain' };
    const [marker] = tracking.peopleReadings(t, floor);
    expect(marker?.pose.position.y).toBe(floor.y);
  });
});
