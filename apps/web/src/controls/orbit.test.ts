import { PerspectiveCamera } from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { describe, expect, it } from 'vitest';
import { pointerEvent } from '../test/screen';
import { DAMPING_AT_60_FPS, dampingFor } from './orbit';

function swiped() {
  const camera = new PerspectiveCamera();
  camera.position.set(0, 5, 10);
  const element = document.createElement('div');
  Object.assign(element, { setPointerCapture() {}, releasePointerCapture() {} });
  Object.defineProperty(element, 'clientWidth', { value: 800 });
  Object.defineProperty(element, 'clientHeight', { value: 600 });
  document.body.append(element);
  const controls = new OrbitControls(camera, element);
  controls.enableDamping = true;
  controls.update();
  const fire = (type: string, x: number) => {
    const event = pointerEvent(type, x, 100, 1, { pointerType: 'mouse', buttons: 1 });
    Object.defineProperty(event, 'button', { value: 0 });
    (type === 'pointerdown' ? element : element.ownerDocument).dispatchEvent(event);
  };
  fire('pointerdown', 100);
  fire('pointermove', 160);
  fire('pointerup', 160);
  return { camera, controls };
}

function coast(frameS: number) {
  const { camera, controls } = swiped();
  let frames = 0;
  do {
    controls.dampingFactor = dampingFor(frameS);
    frames++;
  } while (controls.update() && frames < 10_000);
  return { seconds: frames * frameS, frames, at: camera.position.clone() };
}

describe('the damping of the orbit', () => {
  it('is three’s own 0.05 at 60 frames a second, more for a longer frame, and never 0 or above 1', () => {
    expect(dampingFor(1 / 60)).toBeCloseTo(DAMPING_AT_60_FPS, 10);
    expect(dampingFor(1 / 120)).toBeLessThan(DAMPING_AT_60_FPS);
    expect(dampingFor(0.44)).toBeGreaterThan(0.7);
    expect(dampingFor(0)).toBeGreaterThan(0);
    expect(dampingFor(60)).toBe(1);
  });

  it('lets a swipe coast about as long in seconds at any frame rate, and land in the same place', () => {
    const smooth = coast(1 / 60);
    const slow = coast(0.44);
    expect(smooth.frames).toBeGreaterThan(100);
    expect(slow.frames).toBeLessThan(15);
    expect(slow.seconds).toBeLessThan(smooth.seconds * 3);
    expect(slow.at.distanceTo(smooth.at)).toBeLessThan(0.05);
  });
});
