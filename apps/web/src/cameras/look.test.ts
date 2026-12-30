import {
  EMEET_PIXY_CAMERA,
  fovAt,
  lensPose,
  poseDirection,
  REST_PTZ,
  type CameraPlacement,
} from '@my-home/shared';
import { describe, expect, it, vi } from 'vitest';
import { draggedPtz, lensView, lookStore, wheelFactor, zoomedPtz } from './look';

const PIXY = EMEET_PIXY_CAMERA;
const PLACED: CameraPlacement = { position: [2, 0.9, -1], rotationY: -0.7 };
const FRAME = { width: 1600, height: 900 };

describe("a camera's lens view", () => {
  it('looks from the lens along its axis, at the zoom field of view and the camera aspect', () => {
    for (const state of [
      REST_PTZ,
      { pan: 120, tilt: 30, zoom: 2 },
      { pan: -90, tilt: -30, zoom: 1 },
    ]) {
      const view = lensView(PLACED, state, PIXY);
      const pose = lensPose(PLACED, state, PIXY);
      const { x, y, z } = poseDirection(view.pose);
      [x, y, z].forEach((v, i) => expect(v).toBeCloseTo(pose.forward[i] ?? NaN, 9));
      expect(Object.values(view.pose.position)).toEqual(pose.position);
      expect(view.fovH).toBeCloseTo((fovAt(state.zoom, PIXY).horizontal * Math.PI) / 180, 9);
      expect([view.aspect, view.roll, view.near]).toEqual([16 / 9, 0, 0.02]);
    }
  });
});

describe('dragging and pinching in the view', () => {
  it('turns by the field of view a drag across the frame covers, and the view follows the hand', () => {
    const { horizontal, vertical } = fovAt(1, PIXY);
    const across = draggedPtz(REST_PTZ, [FRAME.width / 4, 0], FRAME, PIXY);
    expect(across.pan).toBeCloseTo(-horizontal / 4, 9);
    const down = draggedPtz(REST_PTZ, [0, FRAME.height / 10], FRAME, PIXY);
    expect(down.tilt).toBeCloseTo(vertical / 10, 9);
    const zoomed = draggedPtz({ ...REST_PTZ, zoom: 2 }, [FRAME.width / 4, 0], FRAME, PIXY);
    expect(Math.abs(zoomed.pan)).toBeLessThan(Math.abs(across.pan));
  });

  it('stays within the limits of pan, tilt and zoom', () => {
    const far = draggedPtz(REST_PTZ, [-1e6, -1e6], FRAME, PIXY);
    expect([far.pan, far.tilt]).toEqual([PIXY.pan[1], PIXY.tilt[0]]);
    expect(zoomedPtz(REST_PTZ, 100, PIXY).zoom).toBe(PIXY.zoom[1]);
    expect(zoomedPtz(REST_PTZ, 0.1, PIXY).zoom).toBe(PIXY.zoom[0]);
    expect(zoomedPtz(REST_PTZ, 1.5, PIXY).zoom).toBeCloseTo(1.5, 9);
  });

  it('zooms in as the wheel turns forward, and out as it turns back', () => {
    expect(wheelFactor(-100)).toBeGreaterThan(1);
    expect(wheelFactor(100)).toBeLessThan(1);
    expect(wheelFactor(100) * wheelFactor(-100)).toBeCloseTo(1, 9);
  });
});

describe('the look store', () => {
  it('holds one camera at a time and tells on a change only', () => {
    const heard = vi.fn();
    const stop = lookStore.subscribe(heard);
    lookStore.through('a');
    lookStore.through('a');
    lookStore.through('b');
    expect(lookStore.looking()).toBe('b');
    lookStore.leave();
    lookStore.leave();
    expect(lookStore.looking()).toBeUndefined();
    expect(heard).toHaveBeenCalledTimes(3);
    stop();
  });
});
