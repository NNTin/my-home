import {
  Box3,
  BoxGeometry,
  DirectionalLight,
  Frustum,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  Ray,
  Vector3,
} from 'three';
import { describe, expect, it } from 'vitest';
import type { Vec3 } from '../geom/types';
import { targetSamples, usesFxaa } from '../scene/output';
import type { LampRoom } from './lamps';
import {
  MARGIN,
  MIN_SIDE,
  SunFit,
  viewInside,
  type ShadowRect,
  type SunInterior,
} from './sunShadow';

const EDGE = 1e-6;
const SUN: Vec3 = [20, 30, 15];

function sunAt(position: Vec3 = SUN) {
  const light = new DirectionalLight();
  light.position.set(...position);
  light.updateMatrixWorld();
  light.target.updateMatrixWorld();
  return light;
}

interface Part {
  min: Vec3;
  max: Vec3;
  cast?: boolean;
  receive?: boolean;
}

const slab = ({ min, max, cast = true, receive = true }: Part) => {
  const mesh = new Mesh(
    new BoxGeometry(max[0] - min[0], max[1] - min[1], max[2] - min[2]),
    new MeshBasicMaterial(),
  );
  mesh.position.set((min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2);
  mesh.castShadow = cast;
  mesh.receiveShadow = receive;
  return mesh;
};

const LAWN: Part = { min: [-30, -0.1, -30], max: [30, 0, 30], cast: false };
const HOUSE: Part[] = [
  { min: [-4.3, 0, -4.3], max: [4.3, 3, -4] },
  { min: [-4.3, 0, 4], max: [4.3, 3, 4.3] },
  { min: [-4.3, 0, -4], max: [-4, 3, 4] },
  { min: [4, 0, -4], max: [4.3, 3, 4] },
  { min: [-4.3, 3, -4.3], max: [4.3, 3.2, 4.3] },
  { min: [-1, 0, -1], max: [1, 0.8, 1] },
];
const SHED: Part = { min: [10, 0, 10], max: [11, 2, 11] };
const HEDGE: Part = { min: [-2, 0, -25], max: [2, 1.5, -24] };
const PARTS = [LAWN, ...HOUSE, SHED, HEDGE];
const WINDOW: Part = { min: [-1, 1, -4.3], max: [1, 2, -4] };

const cornersOf = ({ min, max }: Part): Vec3[] =>
  [0, 1, 2, 3, 4, 5, 6, 7].map((i): Vec3 => [
    i & 1 ? max[0] : min[0],
    i & 2 ? max[1] : min[1],
    i & 4 ? max[2] : min[2],
  ]);

const ROOM: LampRoom = {
  id: 'room',
  levelId: 'level',
  outline: [
    [-4, -4],
    [4, -4],
    [4, 4],
    [-4, 4],
  ],
  floor: 0,
  ceiling: 3,
};
const INTERIOR: SunInterior = {
  rooms: [ROOM],
  min: [-4.3, -0.3, -4.3],
  max: [4.3, 3.3, 4.3],
  portals: [cornersOf(WINDOW)],
};

function garden(parts: Part[] = PARTS) {
  const root = new Group();
  root.add(...parts.map(slab));
  return root;
}

function cameraAt(position: Vec3, at: Vec3, fov = 60) {
  const camera = new PerspectiveCamera(fov, 16 / 9, 0.1, 200);
  camera.position.set(...position);
  camera.lookAt(...at);
  camera.updateMatrixWorld();
  camera.updateProjectionMatrix();
  return camera;
}

const boxOf = ({ min, max }: Part) => new Box3(new Vector3(...min), new Vector3(...max));

const grid = (n: number, m: number) =>
  Array.from({ length: (n + 1) * (m + 1) }, (_, k): [number, number] => [
    Math.floor(k / (m + 1)) / n,
    (k % (m + 1)) / m,
  ]);

const AXES = [
  [0, 1, 2],
  [1, 0, 2],
  [2, 0, 1],
] as const;

function surfacePoints(part: Part, step = 0.25): Vector3[] {
  const { min, max } = boxOf(part);
  const size = max.clone().sub(min);
  const steps = (a: number) => Math.max(1, Math.ceil(size.getComponent(a) / step));
  return AXES.flatMap(([axis, u, v]) =>
    [min, max].flatMap((end) =>
      grid(steps(u), steps(v)).map(([across, along]) => {
        const p = new Vector3();
        p.setComponent(axis, end.getComponent(axis));
        p.setComponent(u, min.getComponent(u) + size.getComponent(u) * across);
        p.setComponent(v, min.getComponent(v) + size.getComponent(v) * along);
        return p;
      }),
    ),
  );
}

const hits = (p: Vector3, toward: Vector3, part: Part) =>
  new Ray(p.clone().addScaledVector(toward, EDGE), toward).intersectsBox(boxOf(part));

function defined<T>(value: T | undefined): T {
  if (value === undefined) throw new Error('expected a value');
  return value;
}

function shadedPoints(parts: Part[] = PARTS, sun: Vec3 = SUN): Vector3[] {
  const toward = new Vector3(...sun).normalize();
  const casters = parts.filter((p) => p.cast !== false);
  return parts
    .filter((p) => p.receive !== false)
    .flatMap((p) => surfacePoints(p, p === LAWN ? 0.5 : 0.25))
    .filter((p) => casters.some((c) => hits(p, toward, c)));
}

function visible(camera: PerspectiveCamera, points: Vector3[]) {
  const frustum = new Frustum().setFromProjectionMatrix(
    new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
  );
  return points.filter((p) => frustum.containsPoint(p));
}

function unmapped(light: DirectionalLight, points: Vector3[]) {
  light.shadow.updateMatrices(light);
  const inside = (v: number) => v >= -EDGE && v <= 1 + EDGE;
  return points
    .filter((p) => {
      const q = p.clone().applyMatrix4(light.shadow.matrix);
      return !(inside(q.x) && inside(q.y) && inside(q.z));
    })
    .map((p) => p.toArray());
}

const side = (rect: ShadowRect) => Math.max(rect.right - rect.left, rect.top - rect.bottom);

function gathered(parts: Part[] = PARTS) {
  const light = sunAt();
  const fit = new SunFit();
  fit.gather(garden(parts), light);
  return { light, fit };
}

const throughWindow = (eye: Vector3) => (p: Vector3) => {
  const plane = (WINDOW.min[2] + WINDOW.max[2]) / 2;
  const t = (plane - eye.z) / (p.z - eye.z);
  if (!(t > 0 && t < 1)) return false;
  const x = eye.x + (p.x - eye.x) * t;
  const y = eye.y + (p.y - eye.y) * t;
  return x >= WINDOW.min[0] && x <= WINDOW.max[0] && y >= WINDOW.min[1] && y <= WINDOW.max[1];
};

const INTERIOR_BOX = new Box3(new Vector3(...INTERIOR.min), new Vector3(...INTERIOR.max));
const inInterior = (p: Vector3) => INTERIOR_BOX.containsPoint(p);

describe('the sun’s shadow fit', () => {
  it('covers, for a moving view, every point a caster shades, depth included', () => {
    const { light, fit } = gathered();
    expect(fit.fit(light, undefined)).toBe(true);
    expect(fit.kind).toBe('whole');
    const shaded = shadedPoints();
    expect(shaded.length).toBeGreaterThan(500);
    expect(unmapped(light, shaded)).toEqual([]);
  });

  it('spans what casts, not a lawn beyond it, and leaves out what is hidden or takes no part', () => {
    const hidden = new Group();
    hidden.visible = false;
    hidden.add(slab({ min: [40, 0, 40], max: [41, 1, 41] }));
    const neither = slab({ min: [-50, 0, -50], max: [-49, 1, -49], cast: false, receive: false });
    const light = sunAt();
    const everything = new SunFit();
    everything.gather(garden().add(hidden, neither), light);
    const casters = new SunFit();
    casters.gather(garden(PARTS.filter((p) => p.cast !== false)), light);
    expect(everything.wholeRect()).toEqual(casters.wholeRect());
  });

  it('reaches as deep as the lowest receiver a caster shades', () => {
    const parts: Part[] = [
      { min: [-1, 9, -1], max: [1, 10, 1] },
      { min: [-20, -20.1, -20], max: [20, -20, 20], cast: false },
    ];
    const { light, fit } = gathered(parts);
    fit.fit(light, undefined);
    const shaded = shadedPoints(parts);
    expect(shaded.length).toBeGreaterThan(0);
    expect(unmapped(light, shaded)).toEqual([]);
  });

  it('takes every instance of an instanced mesh, where they are now', () => {
    const mesh = new InstancedMesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial(), 2);
    mesh.castShadow = true;
    const root = new Group().add(mesh);
    const light = sunAt();
    const fit = new SunFit();
    mesh.setMatrixAt(0, new Matrix4().makeTranslation(0, 0.5, 0));
    mesh.setMatrixAt(1, new Matrix4().makeTranslation(0, 0.5, 0));
    fit.gather(root, light);
    mesh.setMatrixAt(0, new Matrix4().makeTranslation(-10, 0.5, 0));
    mesh.setMatrixAt(1, new Matrix4().makeTranslation(10, 0.5, 0));
    fit.gather(root, light);
    fit.fit(light, undefined);
    const corners = [
      ...cornersOf({ min: [-10.5, 0, -0.5], max: [-9.5, 1, 0.5] }),
      ...cornersOf({ min: [9.5, 0, -0.5], max: [10.5, 1, 0.5] }),
    ].map((c) => new Vector3(...c));
    expect(unmapped(light, corners)).toEqual([]);
  });

  it('fits a settled view to every point it sees that a caster shades, at least twice as sharp', () => {
    const { light, fit } = gathered();
    const whole = defined(fit.wholeRect());
    const camera = cameraAt([-6, 3, -6], [-5.5, 0, -5.5], 50);
    expect(fit.fit(light, { camera })).toBe(true);
    expect(fit.kind).toBe('view');
    const seen = visible(camera, shadedPoints());
    expect(seen.length).toBeGreaterThan(20);
    expect(unmapped(light, seen)).toEqual([]);
    expect(side(whole) / side(defined(fit.fitted))).toBeGreaterThanOrEqual(2);
  });

  it(`keeps each side at least ${MIN_SIDE} m however little the view sees`, () => {
    const { light, fit } = gathered();
    fit.fit(light, { camera: cameraAt([0, 1.3, 0], [0, 0.8, 0.001], 20) });
    const rect = defined(fit.fitted);
    for (const length of [rect.right - rect.left, rect.top - rect.bottom]) {
      expect(length).toBeGreaterThanOrEqual(MIN_SIDE);
      expect(length).toBeLessThanOrEqual(MIN_SIDE + 2 * MARGIN + EDGE);
    }
  });

  it('keeps the last fit while the view sees nothing, and starts from the whole', () => {
    const { light, fit } = gathered();
    const sky = { camera: cameraAt([0, 10, 0], [5, 20, 0]) };
    expect(fit.viewRect(sky)).toBeUndefined();
    fit.fit(light, sky);
    expect(fit.fitted).toEqual(fit.wholeRect());
    const near = { camera: cameraAt([-6, 3, -6], [-5.5, 0, -5.5], 50) };
    fit.fit(light, near);
    const held = fit.fitted;
    expect(fit.fit(light, sky)).toBe(false);
    expect(fit.fitted).toEqual(held);
  });

  it('inside, fits what the rooms show and what the garden shows through a window', () => {
    const { light, fit } = gathered();
    const camera = cameraAt([0, 1.5, 2], [0, 1.2, -4]);
    fit.fit(light, { camera, interior: INTERIOR });
    const seen = visible(camera, shadedPoints());
    const inRoom = seen.filter(inInterior);
    const outside = seen.filter((p) => !inInterior(p) && throughWindow(camera.position)(p));
    expect(inRoom.length).toBeGreaterThan(20);
    expect(outside.some((p) => p.z < -20)).toBe(true);
    expect(unmapped(light, [...inRoom, ...outside])).toEqual([]);
  });

  it('inside, facing a wall without an opening, fits far less than the same view from outside', () => {
    const { light, fit } = gathered();
    const camera = cameraAt([0, 1.5, -2], [0, 1.5, 4]);
    fit.fit(light, { camera });
    const outside = side(defined(fit.fitted));
    fit.fit(light, { camera, interior: INTERIOR });
    expect(side(defined(fit.fitted)) * 2).toBeLessThan(outside);
    const seen = visible(camera, shadedPoints()).filter(inInterior);
    expect(unmapped(light, seen)).toEqual([]);
  });

  it('tells whether the map still holds the view, and whether a settled view would refit it', () => {
    const { light, fit } = gathered();
    const near = { camera: cameraAt([-6, 3, -6], [-5.5, 0, -5.5], 50) };
    expect(fit.fit(light, near)).toBe(true);
    expect(fit.fit(light, near)).toBe(false);
    expect(fit.covers(near)).toBe(true);
    expect(fit.fits(near)).toBe(true);
    const shed = { camera: cameraAt([-6, 3, -6], [10.5, 1, 10.5]) };
    expect(fit.covers(shed)).toBe(false);
    expect(fit.fits(shed)).toBe(false);
    expect(fit.fit(light, shed)).toBe(true);
    expect(fit.fits(shed)).toBe(true);
    fit.fit(light, undefined);
    expect(fit.kind).toBe('whole');
    expect(fit.covers(near)).toBe(true);
    expect(fit.fits(shed)).toBe(false);
  });

  it('a new gather starts again from the whole', () => {
    const { light, fit } = gathered();
    fit.fit(light, { camera: cameraAt([-6, 3, -6], [-5.5, 0, -5.5], 50) });
    fit.gather(garden(), light);
    expect(fit.kind).toBe('whole');
    expect(fit.fitted).toBeUndefined();
  });

  it('fits nothing, leaves the camera alone and asks no refit, when nothing casts', () => {
    const light = sunAt();
    const fit = new SunFit();
    expect(fit.gather(garden([LAWN]), light)).toBe(false);
    const before = light.shadow.camera.left;
    expect(fit.fit(light, undefined)).toBe(false);
    expect(light.shadow.camera.left).toBe(before);
    expect(fit.fits({ camera: cameraAt([-6, 3, -6], [-5.5, 0, -5.5], 50) })).toBe(true);
  });
});

describe('the view inside', () => {
  it('is the house only for an eye view in one of its rooms', () => {
    expect(viewInside(INTERIOR, true, new Vector3(0, 1.5, 0))).toBe(INTERIOR);
    expect(viewInside(INTERIOR, false, new Vector3(0, 1.5, 0))).toBeUndefined();
    expect(viewInside(INTERIOR, true, new Vector3(0, 1.5, -8))).toBeUndefined();
    expect(viewInside(INTERIOR, true, new Vector3(0, 5, 0))).toBeUndefined();
    expect(viewInside(undefined, true, new Vector3(0, 1.5, 0))).toBeUndefined();
  });
});

describe('anti-aliasing of the frame’s target', () => {
  it('the fast target has no samples and takes FXAA, on every device', () => {
    expect(targetSamples('fast')).toBe(0);
    expect(usesFxaa('fast')).toBe(true);
  });

  it('the beautiful target has 4 samples on every device', () => {
    expect(targetSamples('beautiful')).toBe(4);
    expect(usesFxaa('beautiful')).toBe(false);
  });
});
