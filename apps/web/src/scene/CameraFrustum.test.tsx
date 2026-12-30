import { EMEET_PIXY_CAMERA, fovAt, lensPose, REST_PTZ, type PtzState } from '@my-home/shared';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import type { BufferGeometry, Material, Mesh, Object3D } from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { ptzStore, type PlacedCamera } from '../cameras/ptz-store';
import type { Vec3 } from '../geom/types';
import { lensView } from '../cameras/look';
import {
  CAMERA_FRUSTUM_LENGTH,
  cameraFrustum,
  CameraFrustums,
  LensOrFrustums,
} from './CameraFrustum';
import type { FurnitureView } from './FurnitureLayer';

const RAD = Math.PI / 180;
const ID = 'souterrain-emeet-pixy-1';
const camera: PlacedCamera = {
  capability: EMEET_PIXY_CAMERA,
  home: { pan: -20, tilt: -10, zoom: 1 },
};

const piece = (over: Partial<FurnitureView> = {}): FurnitureView => ({
  id: ID,
  position: [1.2, 0.93, -2.4],
  rotationY: 0.3,
  size: { width: 0.05, depth: 0.05, height: 0.1 },
  parts: [],
  camera,
  selected: true,
  colliding: false,
  ...over,
});

const bed: FurnitureView = {
  id: 'souterrain-bed-1',
  position: [0, 0, 0],
  rotationY: 0,
  size: { width: 1, depth: 2, height: 0.5 },
  parts: [],
  selected: true,
  colliding: false,
};

const minus = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const length = (v: Vec3) => Math.hypot(...v);
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

afterEach(() => ptzStore.clear());

describe("a camera's frustum", () => {
  it('runs from the lens along its axis, as wide and high as the field of view at the zoom', () => {
    const states: PtzState[] = [
      REST_PTZ,
      { pan: 90, tilt: 0, zoom: 1 },
      { pan: -40, tilt: 30, zoom: 1.5 },
    ];
    for (const state of states) {
      const placed = piece();
      const pose = lensPose(placed, state, EMEET_PIXY_CAMERA);
      const { horizontal, vertical } = fovAt(state.zoom, EMEET_PIXY_CAMERA);
      const { apex, corners } = cameraFrustum(placed, state, camera);
      const [a, b, , d] = corners as [Vec3, Vec3, Vec3, Vec3];
      apex.forEach((v, i) => expect(v).toBeCloseTo(pose.position[i] ?? NaN, 9));
      const centre = corners.reduce<Vec3>(
        (sum, c) => [sum[0] + c[0] / 4, sum[1] + c[1] / 4, sum[2] + c[2] / 4],
        [0, 0, 0],
      );
      const axis = minus(centre, apex);
      expect(length(axis)).toBeCloseTo(CAMERA_FRUSTUM_LENGTH, 9);
      expect(dot(axis, pose.forward) / CAMERA_FRUSTUM_LENGTH).toBeCloseTo(1, 9);
      const across = minus(b, a);
      expect(length(across)).toBeCloseTo(
        2 * CAMERA_FRUSTUM_LENGTH * Math.tan((horizontal * RAD) / 2),
        9,
      );
      expect(dot(across, pose.right) / length(across)).toBeCloseTo(1, 9);
      const down = minus(d, a);
      expect(length(down)).toBeCloseTo(
        2 * CAMERA_FRUSTUM_LENGTH * Math.tan((vertical * RAD) / 2),
        6,
      );
      expect(dot(down, pose.up) / length(down)).toBeCloseTo(-1, 9);
    }
  });

  it('swings with the pan and narrows with the zoom', () => {
    const at = (state: PtzState) => cameraFrustum(piece(), state, camera).corners;
    const width = (c: Vec3[]) => length(minus(c[1] ?? [0, 0, 0], c[0] ?? [0, 0, 0]));
    expect(width(at({ ...REST_PTZ, zoom: 1.5 }))).toBeLessThan(width(at(REST_PTZ)));
    expect(at({ ...REST_PTZ, pan: 60 })).not.toEqual(at(REST_PTZ));
  });
});

const frustumOf = (root: Object3D) => root.getObjectByName(`frustum-${ID}`);
const facesOf = (root: Object3D) => {
  const frustum = frustumOf(root);
  const mesh = frustum?.children.find((child): child is Mesh => 'isMesh' in child);
  const geometry: BufferGeometry | undefined = mesh?.geometry;
  return geometry?.getAttribute('position').array;
};

describe('the frustums in the scene', () => {
  it('draws one only for a selected camera', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <CameraFrustums items={[piece({ selected: false })]} />,
    );
    const root = renderer.scene.instance;
    expect(frustumOf(root)).toBeUndefined();
    await renderer.update(<CameraFrustums items={[piece()]} />);
    expect(frustumOf(root)).toBeDefined();
    await renderer.update(<CameraFrustums items={[bed]} />);
    expect(root.getObjectByName('frustum-souterrain-bed-1')).toBeUndefined();
    expect(frustumOf(root)).toBeUndefined();
    await renderer.unmount();
  });

  it("keeps the frustum's materials in the scene while the home has a camera, drawing nothing", async () => {
    const programOf = (object: Object3D | undefined) => {
      const { material } = object as Mesh;
      const { type, transparent, side, depthWrite } = material as Material;
      return { type, transparent, side, depthWrite };
    };
    const ahead = (root: Object3D) => root.getObjectByName('frustum-materials-ahead');
    const renderer = await ReactThreeTestRenderer.create(
      <CameraFrustums items={[piece({ selected: false })]} />,
    );
    const root = renderer.scene.instance;
    const stand = ahead(root);
    expect(stand?.children).toHaveLength(2);
    for (const child of stand?.children ?? [])
      expect((child as Mesh).geometry.getAttribute('position').count).toBe(0);
    await renderer.update(<CameraFrustums items={[piece()]} />);
    const drawn = frustumOf(root)?.children ?? [];
    expect(drawn.map(programOf)).toEqual(ahead(root)?.children.map(programOf));
    await renderer.update(<CameraFrustums items={[bed]} />);
    expect(ahead(root)).toBeUndefined();
    await renderer.unmount();
  });

  it('is hidden while the view is from a lens, a camera looked through or a photo', async () => {
    const rose = { ref: { current: null }, northBearing: 0 };
    const view = lensView(piece(), REST_PTZ, EMEET_PIXY_CAMERA);
    const renderer = await ReactThreeTestRenderer.create(
      <LensOrFrustums viewpoint={view} rose={rose} items={[piece()]} />,
    );
    expect(frustumOf(renderer.scene.instance)).toBeUndefined();
    await renderer.update(<LensOrFrustums viewpoint={undefined} rose={rose} items={[piece()]} />);
    expect(frustumOf(renderer.scene.instance)).toBeDefined();
    await renderer.unmount();
  });

  it('builds its geometry again only when the camera turns, zooms or moves', async () => {
    const renderer = await ReactThreeTestRenderer.create(<CameraFrustums items={[piece()]} />);
    const root = renderer.scene.instance;
    const first = facesOf(root);
    expect(first).toBeDefined();
    await renderer.update(<CameraFrustums items={[piece()]} />);
    expect(facesOf(root)).toBe(first);
    await ReactThreeTestRenderer.act(
      async () => void ptzStore.set(ID, { pan: 40, tilt: 0, zoom: 1.2 }, camera),
    );
    const turned = facesOf(root);
    expect(turned).not.toBe(first);
    await renderer.update(<CameraFrustums items={[piece({ position: [2, 0.93, -2.4] })]} />);
    expect(facesOf(root)).not.toBe(turned);
    await renderer.unmount();
  });
});
