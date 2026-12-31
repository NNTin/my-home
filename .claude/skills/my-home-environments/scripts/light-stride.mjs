import { setTimeout as wait } from 'node:timers/promises';
import { TIMEOUT } from './timeouts.mjs';
import { figure } from './waits.mjs';

export const QUIET_FRAMES = 3;
export const STILL_FRAMES = 6;
export const WALK_FRAME_MS = 250;

export function stillWithin([frames]) {
  return new Promise((resolve) => {
    let seen = 0;
    const look = () => {
      if (document.documentElement.getAttribute('data-app-figure') === 'still')
        return resolve({ still: true, frames: seen });
      if (seen >= frames) return resolve({ still: false, frames: seen });
      seen += 1;
      window.requestAnimationFrame(look);
    };
    look();
  });
}

export async function figureStillFor(page, frames = STILL_FRAMES) {
  const guard = new AbortController();
  const outcome = await Promise.race([
    page.evaluate(stillWithin, [frames]),
    wait(TIMEOUT.SETTLE, undefined, { signal: guard.signal }).then(
      () => undefined,
      () => undefined,
    ),
  ]);
  guard.abort();
  if (outcome?.still) return;
  const why = outcome
    ? `${outcome.frames} frames`
    : `${TIMEOUT.SETTLE} ms without ${frames} frames drawn`;
  throw new Error(
    `the walk figure did not stand still within ${frames} frames (${why}); it was ${JSON.stringify(await figure(page))}`,
  );
}

export function armStride([key, x, z, far, quietMs, quietFrames, walkFrameMs]) {
  const state = {
    done: false,
    pressed: false,
    at: undefined,
    walking: 0,
    still: 0,
    gap: 0,
    last: 0,
    frames: 0,
    pushed: 0,
    moves: 0,
    pressAt: undefined,
    pushAt: undefined,
    yaw: undefined,
    turned: 0,
    ended: '',
  };
  globalThis[key]?.stop?.();
  globalThis[key] = state;
  const pad = document.querySelector('.joystick');
  const offset = (e) => {
    const box = pad?.getBoundingClientRect?.();
    if (!box || typeof e?.clientX !== 'number') return undefined;
    return [
      Math.round(e.clientX - (box.left + box.width / 2)),
      Math.round(e.clientY - (box.top + box.height / 2)),
    ];
  };
  const pressed = (e) => {
    state.pressAt = offset(e);
    state.pressed = true;
    state.walking = 0;
    state.still = 0;
    state.frames = 0;
  };
  const pushed = (e) => {
    if (!state.pressed) return;
    state.moves += 1;
    state.pushAt = offset(e);
    state.walking = 0;
    state.still = 0;
    state.pushed = state.frames;
  };
  pad?.addEventListener('pointerdown', pressed, { once: true });
  pad?.addEventListener('pointermove', pushed);
  let frame = 0;
  state.stop = () => {
    window.cancelAnimationFrame(frame);
    pad?.removeEventListener('pointerdown', pressed);
    pad?.removeEventListener('pointermove', pushed);
  };
  const step = () => {
    const hud = document.querySelector('[data-testid=walk-hud]');
    const now = performance.now();
    const gap = state.last ? now - state.last : 0;
    state.gap = Math.max(state.gap, gap);
    state.last = now;
    if (state.pressed) state.frames += 1;
    if (hud) {
      const at = [Number(hud.dataset.x), Number(hud.dataset.z)];
      const yaw = Number(hud.dataset.yaw);
      if (Number.isFinite(yaw)) {
        if (!state.pressed || state.yaw === undefined) state.yaw = yaw;
        else state.turned = Math.max(state.turned, Math.abs(yaw - state.yaw));
      }
      if (state.at === undefined || state.at[0] !== at[0] || state.at[1] !== at[1]) {
        state.at = at;
        if (state.pressed) {
          state.walking = 0;
          state.still = 0;
        }
      } else if (state.pressed) {
        state.still += 1;
        state.walking += Math.min(gap, walkFrameMs);
      }
      const walked = Math.hypot(at[0] - x, at[1] - z) >= far;
      const quiet = state.pressed && state.walking >= quietMs && state.still >= quietFrames;
      if (walked || quiet) {
        state.done = true;
        state.ended = walked ? 'walked' : 'quiet';
        state.stop();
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

export const strideEnded = (page, key) =>
  page.evaluate((name) => {
    const state = globalThis[name];
    return (
      state && {
        how: state.ended,
        gap: state.gap / 1000,
        pushed: state.pushed,
        moves: state.moves,
        pressAt: state.pressAt,
        pushAt: state.pushAt,
        turned: state.turned,
        still: state.still,
        walking: state.walking / 1000,
      }
    );
  }, key);

const px = (at) => (at ? `(${at[0]}, ${at[1]}) px` : 'unknown');

export const padLine = (ended) =>
  `, pressed at ${px(ended.pressAt)} from the pad's centre, ${ended.moves} pushes, the last to ${px(ended.pushAt)}, turned ${ended.turned.toFixed(3)} rad${ended.walking === undefined ? '' : `, unmoved for ${ended.still} frames and ${ended.walking.toFixed(2)} s of walking`}`;

const eyeLine = (eye) =>
  eye
    ? `, eye: seen ${eye.seen.toFixed(2)} st, key ${eye.key.toFixed(2)} st, target ${eye.target.toFixed(2)} st, adapted ${eye.adapted.toFixed(2)} st`
    : '';

export const stopLine = (stop, past) =>
  `stop  ${past.toFixed(3)} m past the door, brightness ${stop.luminance.toFixed(3)}, light ${stop.linear.toFixed(4)}${eyeLine(stop.settled?.eye)}, ${stop.moving ? `while moving ${stop.moving.luma.toFixed(3)}` : 'no frame while moving'}, ${stop.drawn} frames, lamp light ${stop.light?.lampOutput?.toFixed(2) ?? '?'}${stop.ended ? `, stride ${stop.ended.how}, pushed after ${stop.ended.pushed} frames, longest frame ${stop.ended.gap.toFixed(2)} s${stop.ended.how === 'quiet' && stop.ended.moves !== undefined ? padLine(stop.ended) : ''}` : ''}, after ${stop.seconds.toFixed(0)} s`;
