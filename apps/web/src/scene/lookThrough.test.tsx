import {
  EMEET_PIXY_CAMERA,
  fovAt,
  lensPose,
  REST_PTZ,
  type CameraPlacement,
  type PtzState,
} from '@my-home/shared';
import { useThree } from '@react-three/fiber';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { useEffect } from 'react';
import { PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { lensView, LOOK_NEAR } from '../cameras/look';
import { frustumCorners } from '../photos/frustum';
import { ViewpointRig, type Viewpoint } from './PhotoMarkers';

const RAD = Math.PI / 180;
const CELL: CameraPlacement = { position: [1.2, 0.93, -2.4], rotationY: 0.3 };

let seen: PerspectiveCamera | undefined;
const keep = (camera: PerspectiveCamera) => {
  seen = camera;
};
function Spy() {
  const camera = useThree((s) => s.camera);
  useEffect(() => keep(camera as PerspectiveCamera), [camera]);
  return null;
}

const cameraNow = () => {
  if (!seen) throw new Error('no camera');
  return seen;
};

async function lookAt(state: PtzState, size: { width: number; height: number }) {
  const view: Viewpoint = lensView(CELL, state, EMEET_PIXY_CAMERA);
  const renderer = await ReactThreeTestRenderer.create(
    <>
      <Spy />
      <ViewpointRig viewpoint={view} />
    </>,
    size,
  );
  await renderer.advanceFrames(1, 16);
  return renderer;
}

const near = (a: readonly number[], b: readonly number[]) =>
  a.forEach((value, i) => expect(value).toBeCloseTo(b[i] ?? NaN, 6));

describe('looking through a camera', () => {
  it('puts the viewer camera at the lens, along its axis, at the near plane of the cabinet', async () => {
    for (const state of [
      REST_PTZ,
      { pan: 90, tilt: 0, zoom: 1 },
      { pan: -40, tilt: -25, zoom: 1.5 },
    ]) {
      const renderer = await lookAt(state, { width: 1600, height: 900 });
      const camera = cameraNow();
      const pose = lensPose(CELL, state, EMEET_PIXY_CAMERA);
      near(camera.position.toArray(), pose.position);
      near(camera.getWorldDirection(new Vector3()).toArray(), pose.forward);
      expect(camera.near).toBe(LOOK_NEAR);
      expect(camera.fov).toBeCloseTo(fovAt(state.zoom, EMEET_PIXY_CAMERA).vertical, 6);
      await renderer.unmount();
    }
  });

  it('keeps the 16:9 frame inside a wider or a narrower stage', async () => {
    const at = async (width: number, height: number) => {
      const renderer = await lookAt(REST_PTZ, { width, height });
      const fov = cameraNow().fov;
      await renderer.unmount();
      return fov;
    };
    const { horizontal, vertical } = fovAt(1, EMEET_PIXY_CAMERA);
    expect(Math.abs(horizontal - 65.7)).toBeLessThan(0.1);
    expect(Math.abs(fovAt(1.5, EMEET_PIXY_CAMERA).horizontal - 46.6)).toBeLessThan(0.1);
    expect(await at(2000, 900)).toBeCloseTo(vertical, 6);
    expect(await at(900, 900)).toBeCloseTo(horizontal, 6);
  });

  it('restores the camera it found when the view is left', async () => {
    const before = new PerspectiveCamera(45, 16 / 9, 0.1, 500);
    before.position.set(6, 9, 11);
    before.lookAt(0, 0, 0);
    const renderer = await ReactThreeTestRenderer.create(<Spy />, { width: 1600, height: 900 });
    const camera = cameraNow();
    camera.position.copy(before.position);
    camera.quaternion.copy(before.quaternion);
    Object.assign(camera, { fov: 45, near: 0.1 });
    await renderer.update(
      <>
        <Spy />
        <ViewpointRig viewpoint={lensView(CELL, REST_PTZ, EMEET_PIXY_CAMERA)} />
      </>,
    );
    await renderer.advanceFrames(1, 16);
    expect(camera.near).toBe(LOOK_NEAR);
    await renderer.update(<Spy />);
    near(camera.position.toArray(), before.position.toArray());
    near(camera.quaternion.toArray(), before.quaternion.toArray());
    expect([camera.fov, camera.near]).toEqual([45, 0.1]);
    await renderer.unmount();
  });

  it("frames a fixture camera's corners in its cabinet cell at the home position", () => {
    const view = lensView(CELL, REST_PTZ, EMEET_PIXY_CAMERA);
    const corners = frustumCorners(view.pose, view.fovH, view.aspect, 1);
    expect(view.fovH).toBeCloseTo(fovAt(1, EMEET_PIXY_CAMERA).horizontal * RAD, 9);
    expect(corners.map((c) => c.map((v) => Number(v.toFixed(4))))).toMatchInlineSnapshot(`
      [
        [
          2.1196,
          1.37,
          -1.6096,
        ],
        [
          0.8873,
          1.37,
          -1.2284,
        ],
        [
          0.8873,
          0.6444,
          -1.2284,
        ],
        [
          2.1196,
          0.6444,
          -1.6096,
        ],
      ]
    `);
  });
});
