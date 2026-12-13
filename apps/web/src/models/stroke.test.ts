import { BoxGeometry, Group, Mesh, OrthographicCamera } from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createScope } from '../scope/scope';
import { beginStroke, HOLD_MS, strokeSampler } from './stroke';

const pointer = (type: string, x = 20, pointerId = 7) =>
  new PointerEvent(type, { pointerId, clientX: x, clientY: 10, bubbles: true });

function hold() {
  const scope = createScope();
  const canvas = document.createElement('canvas');
  canvas.setPointerCapture = vi.fn();
  canvas.hasPointerCapture = () => true;
  canvas.releasePointerCapture = vi.fn();
  const send = vi.fn();
  const swallow = vi.fn();
  beginStroke(
    scope,
    canvas,
    pointer('pointerdown'),
    (x) => (x > 120 ? undefined : x / 100),
    swallow,
    send,
  );
  return { canvas, send, scope, swallow };
}

describe('stroking a cat', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => vi.useRealTimers());

  it('measures the side of a hit in the cat’s frame and ignores empty space', () => {
    const canvas = document.createElement('canvas');
    canvas.getBoundingClientRect = () => new DOMRect(30, 20, 200, 200);
    const camera = new OrthographicCamera(-0.1, 0.1, 0.1, -0.1, 0.01, 2);
    camera.position.set(1, 0, 1);
    camera.updateMatrixWorld();
    const node = new Group();
    node.position.x = 1;
    node.rotation.y = Math.PI;
    const mesh = new Mesh(new BoxGeometry(0.1, 0.1, 0.1));
    node.add(mesh);
    node.updateMatrixWorld();
    const sample = strokeSampler(node, mesh, camera, canvas);
    expect(sample(175, 120)).toBeCloseTo(-1);
    expect(sample(85, 120)).toBeCloseTo(1);
    expect(sample(190, 120)).toBeUndefined();
    node.visible = false;
    expect(sample(130, 120)).toBeUndefined();
  });

  it('lets a tap, camera drag or second finger cancel before capture', () => {
    for (const event of [
      pointer('pointerup'),
      pointer('pointermove', 28),
      pointer('pointerdown', 20, 2),
    ]) {
      const { canvas, send, scope } = hold();
      window.dispatchEvent(event);
      vi.advanceTimersByTime(HOLD_MS);
      expect(canvas.setPointerCapture).not.toHaveBeenCalled();
      expect(send).not.toHaveBeenCalled();
      expect(scope.ended).toBe(true);
    }
  });

  it('captures after a hold and follows the same pointer until it leaves the cat', () => {
    const { canvas, send, swallow } = hold();
    vi.advanceTimersByTime(HOLD_MS);
    expect(canvas.setPointerCapture).toHaveBeenCalledWith(7);
    expect(send).toHaveBeenCalledWith({ kind: 'stroke', side: 0.2 });
    window.dispatchEvent(pointer('pointermove', -40));
    expect(send).toHaveBeenLastCalledWith({ kind: 'stroke', side: -0.4 });
    window.dispatchEvent(pointer('pointerup', 20, 8));
    expect(send).toHaveBeenCalledTimes(2);
    window.dispatchEvent(pointer('pointermove', 123));
    window.dispatchEvent(pointer('pointerup'));
    expect(send).toHaveBeenCalledTimes(3);
    expect(swallow).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenLastCalledWith({ kind: 'release' });
    expect(canvas.releasePointerCapture).toHaveBeenCalledWith(7);
  });

  it('ends a stroke on release, cancellation, escape, hidden tab or loss of capture', () => {
    for (const event of [
      pointer('pointerup'),
      pointer('pointercancel'),
      new KeyboardEvent('keydown', { key: 'Escape' }),
      new Event('visibilitychange'),
      pointer('lostpointercapture'),
    ]) {
      const { canvas, send, scope } = hold();
      vi.advanceTimersByTime(HOLD_MS);
      const target =
        event.type === 'visibilitychange'
          ? document
          : event.type === 'lostpointercapture'
            ? canvas
            : window;
      target.dispatchEvent(event);
      expect(scope.ended).toBe(true);
      expect(send).toHaveBeenLastCalledWith({ kind: 'release' });
    }
  });
});
