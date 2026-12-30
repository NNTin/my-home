import { EMEET_PIXY_CAMERA } from '@my-home/shared';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { drawnInset } from '../cameras/inset';
import { CAMERA_INSET_KEY, insetChoice } from '../cameras/insetChoice';
import { ptzStore, type PlacedCamera } from '../cameras/ptz-store';
import { cameraInset } from './cameraInset';
import { CameraFrustums } from './CameraFrustum';
import type { FurnitureView } from './FurnitureLayer';

const ID = 'souterrain-emeet-pixy-1';
const camera: PlacedCamera = { capability: EMEET_PIXY_CAMERA, home: { pan: 0, tilt: 0, zoom: 1 } };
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

afterEach(() => {
  ptzStore.clear();
  localStorage.removeItem(CAMERA_INSET_KEY);
  insetChoice.reread();
  vi.restoreAllMocks();
});

const mount = (items: FurnitureView[], width = 1600, height = 900) =>
  ReactThreeTestRenderer.create(<CameraFrustums items={items} />, { width, height });

describe("the selected camera's picture", () => {
  it('is drawn in the corner of a desktop for the selected camera only, and gone with it', async () => {
    const renderer = await mount([piece({ selected: false })]);
    expect(drawnInset.now()).toBeUndefined();
    await renderer.update(<CameraFrustums items={[piece()]} />);
    expect(drawnInset.now()).toEqual({
      id: ID,
      rect: { left: 1264, top: 648, width: 320, height: 180 },
    });
    await renderer.unmount();
    expect(drawnInset.now()).toBeUndefined();
  });

  it('is not drawn on a phone held upright, nor once it is closed', async () => {
    const upright = await mount([piece()], 390, 844);
    expect(drawnInset.now()).toBeUndefined();
    await upright.unmount();
    const renderer = await mount([piece()]);
    expect(drawnInset.now()).toBeDefined();
    await ReactThreeTestRenderer.act(async () => insetChoice.set(false));
    expect(drawnInset.now()).toBeUndefined();
    await renderer.unmount();
  });

  it('asks for a frame only when the camera turns or the stage changes, not on every render', async () => {
    const aimed = vi.spyOn(cameraInset, 'aimAt');
    const changes = () => aimed.mock.results.filter((r) => r.value === true).length;
    const renderer = await mount([piece()]);
    expect(changes()).toBe(1);
    await renderer.update(<CameraFrustums items={[piece()]} />);
    await renderer.update(<CameraFrustums items={[piece()]} />);
    expect(changes()).toBe(1);
    await ReactThreeTestRenderer.act(
      async () => void ptzStore.set(ID, { pan: 30, tilt: 0, zoom: 1.2 }, camera),
    );
    expect(changes()).toBe(2);
    expect(cameraInset.camera.fov).toBeLessThan(40);
    await renderer.unmount();
  });
});
