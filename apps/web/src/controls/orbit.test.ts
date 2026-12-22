import { PerspectiveCamera } from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { describe, expect, it } from 'vitest';
import { pointerEvent } from '../test/screen';
import { DAMPING_AT_60_FPS, dampingFor, FrameDamping } from './orbit';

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

function coast(frameS: number, firstS = frameS) {
  const { camera, controls } = swiped();
  const damping = new FrameDamping();
  controls.addEventListener('change', () => damping.changed());
  const factors: number[] = [];
  let frames = 0;
  let moved: boolean;
  do {
    controls.dampingFactor = damping.before(frames === 0 ? firstS : frameS);
    factors.push(controls.dampingFactor);
    moved = controls.update();
    damping.after();
    frames++;
  } while (moved && frames < 10_000);
  return { seconds: frames * frameS, frames, factors, at: camera.position.clone() };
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

  it('counts no idle gap as a frame: a swipe after a still view glides at 60 frames a second', () => {
    const afterIdle = coast(1 / 60, 5);
    expect(afterIdle.factors[0]).toBeCloseTo(DAMPING_AT_60_FPS, 10);
    expect(afterIdle.frames).toBeGreaterThan(100);
    expect(afterIdle.frames).toBe(coast(1 / 60).frames);
  });

  it('takes a slow device’s frame time from frames that follow each other, not from the gap before them', () => {
    const slow = coast(0.44, 5);
    expect(slow.factors[0]).toBeCloseTo(DAMPING_AT_60_FPS, 10);
    expect(slow.factors[2]).toBeCloseTo(dampingFor(0.44), 10);
    expect(slow.frames).toBeLessThan(20);
  });

  it('after the view has come to rest, the next frame uses the last frame time it measured', () => {
    const damping = new FrameDamping();
    damping.before(1 / 60);
    damping.changed();
    damping.after();
    damping.before(0.2);
    damping.changed();
    damping.after();
    damping.before(0.2);
    damping.after();
    expect(damping.before(3)).toBeCloseTo(dampingFor(0.2), 10);
  });
});
