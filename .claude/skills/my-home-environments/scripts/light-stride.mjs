export const QUIET_FRAMES = 3;

export function armStride([key, x, z, far, quietMs, quietFrames]) {
  const state = {
    done: false,
    pressed: false,
    at: undefined,
    since: 0,
    still: 0,
    gap: 0,
    last: 0,
    ended: '',
  };
  globalThis[key]?.stop?.();
  globalThis[key] = state;
  const pad = document.querySelector('.joystick');
  const pressed = () => {
    state.pressed = true;
    state.since = performance.now();
    state.still = 0;
  };
  pad?.addEventListener('pointerdown', pressed, { once: true });
  let frame = 0;
  state.stop = () => {
    window.cancelAnimationFrame(frame);
    pad?.removeEventListener('pointerdown', pressed);
  };
  const step = () => {
    const hud = document.querySelector('[data-testid=walk-hud]');
    const now = performance.now();
    if (state.last) state.gap = Math.max(state.gap, now - state.last);
    state.last = now;
    if (hud) {
      const at = [Number(hud.dataset.x), Number(hud.dataset.z)];
      if (state.at === undefined || state.at[0] !== at[0] || state.at[1] !== at[1]) {
        state.at = at;
        if (state.pressed) {
          state.since = now;
          state.still = 0;
        }
      } else if (state.pressed) state.still += 1;
      const walked = Math.hypot(at[0] - x, at[1] - z) >= far;
      const quiet = state.pressed && now - state.since >= quietMs && state.still >= quietFrames;
      if (walked || quiet) {
        state.done = true;
        state.ended = walked ? 'walked' : 'quiet';
        pad?.dispatchEvent(
          new window.PointerEvent('pointercancel', { pointerId: 1, bubbles: true }),
        );
        return;
      }
    }
    frame = window.requestAnimationFrame(step);
  };
  frame = window.requestAnimationFrame(step);
}

export const stopLine = (stop, past) =>
  `stop  ${past.toFixed(3)} m past the door, brightness ${stop.luminance.toFixed(3)}, light ${stop.linear.toFixed(4)}, ${stop.moving ? `while moving ${stop.moving.luma.toFixed(3)}` : 'no frame while moving'}, ${stop.drawn} frames, lamp light ${stop.light?.lampOutput?.toFixed(2) ?? '?'}${stop.ended ? `, stride ${stop.ended.how}, longest frame ${stop.ended.gap.toFixed(2)} s` : ''}, after ${stop.seconds.toFixed(0)} s`;
