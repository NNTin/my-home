import type { ActorCommand } from '../actors/store';
import type { Scope } from '../scope/scope';

export const HOLD_MS = 350;
export const DRAG_PIXELS = 6;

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
