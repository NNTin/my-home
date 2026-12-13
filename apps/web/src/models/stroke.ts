import { Raycaster, Vector2, type Camera, type Object3D } from 'three';
import type { ActorCommand } from '../actors/store';
import type { Scope } from '../scope/scope';

export const HOLD_MS = 350;
export const DRAG_PIXELS = 6;

const CHEEK_WIDTH = 0.045;

export function strokeSampler(
  node: Object3D,
  mesh: Object3D,
  camera: Camera,
  canvas: HTMLCanvasElement,
) {
  const ray = new Raycaster();
  const point = new Vector2();
  return (x: number, y: number) => {
    if (!node.visible) return;
    const box = canvas.getBoundingClientRect();
    point.set((2 * (x - box.left)) / box.width - 1, 1 - (2 * (y - box.top)) / box.height);
    ray.setFromCamera(point, camera);
    const hit = ray.intersectObject(mesh, false)[0];
    if (hit) return node.worldToLocal(hit.point).x / CHEEK_WIDTH;
  };
}

export function beginStroke(
  scope: Scope,
  canvas: HTMLCanvasElement,
  down: PointerEvent,
  sample: (x: number, y: number) => number | undefined,
  swallowNextClick: () => void,
  send: (action: ActorCommand) => void,
) {
  let active = false;
  const { pointerId, clientX, clientY } = down;
  const release = (event: PointerEvent) => {
    if (event.pointerId === pointerId) scope.end();
  };
  scope.listen(window, 'pointerup', release, true);
  scope.listen(window, 'pointercancel', release, true);
  scope.listen(canvas, 'lostpointercapture', release);
  scope.listen(window, 'pointerdown', () => scope.end(), true);
  scope.listen(window, 'blur', () => scope.end());
  scope.listen(document, 'visibilitychange', () => scope.end());
  scope.listen(window, 'keydown', (event) => {
    if (event.key === 'Escape') scope.end();
  });
  scope.listen(
    window,
    'pointermove',
    (event) => {
      if (event.pointerId !== pointerId) return;
      if (!active) {
        if (Math.hypot(event.clientX - clientX, event.clientY - clientY) > DRAG_PIXELS) scope.end();
        return;
      }
      event.stopPropagation();
      const side = sample(event.clientX, event.clientY);
      if (side === undefined) return scope.end();
      send({ kind: 'stroke', side });
    },
    true,
  );
  scope.after(HOLD_MS, () => {
    const side = sample(clientX, clientY);
    if (side === undefined) return scope.end();
    active = true;
    canvas.setPointerCapture(pointerId);
    swallowNextClick();
    send({ kind: 'stroke', side });
    scope.onEnd(() => {
      if (canvas.hasPointerCapture(pointerId)) canvas.releasePointerCapture(pointerId);
      send({ kind: 'release' });
    });
  });
}
