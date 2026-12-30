import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { armStride, QUIET_FRAMES, stopLine } from './light-stride.mjs';

const stop = {
  luminance: 0.291,
  linear: 0.0971,
  moving: { luma: 0.291 },
  drawn: 3,
  light: { lampOutput: 0 },
  seconds: 25,
};

describe('the light check’s stop line', () => {
  it('says how a stride ended and its longest frame', () => {
    assert.equal(
      stopLine({ ...stop, ended: { how: 'quiet', gap: 1.84 } }, -0.055),
      'stop  -0.055 m past the door, brightness 0.291, light 0.0971, while moving 0.291, 3 frames, lamp light 0.00, stride quiet, longest frame 1.84 s, after 25 s',
    );
  });

  it('says nothing of a stride before the first one', () => {
    assert.equal(
      stopLine({ ...stop, moving: undefined }, -0.355),
      'stop  -0.355 m past the door, brightness 0.291, light 0.0971, no frame while moving, 3 frames, lamp light 0.00, after 25 s',
    );
  });
});

function page() {
  const frames = [];
  const hud = { dataset: { x: '0.00', z: '0.00' } };
  const pad = {
    addEventListener: (_type, run) => {
      pad.press = run;
    },
    removeEventListener: () => {},
    dispatchEvent: () => {},
  };
  let clock = 0;
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'performance');
  globalThis.document = {
    querySelector: (selector) => (selector === '.joystick' ? pad : hud),
  };
  globalThis.window = {
    requestAnimationFrame: (run) => frames.push(run),
    cancelAnimationFrame: () => {},
    PointerEvent: class {},
  };
  Object.defineProperty(globalThis, 'performance', {
    value: { now: () => clock },
    configurable: true,
  });
  return {
    hud,
    press: () => pad.press(),
    frame(ms) {
      clock += ms;
      frames.shift()?.();
    },
    restore() {
      delete globalThis.document;
      delete globalThis.window;
      Object.defineProperty(globalThis, 'performance', saved);
    },
  };
}

describe('a stride of the light check', () => {
  it('waits for frames to move the figure when each frame takes longer than the quiet time', () => {
    const p = page();
    try {
      armStride(['stride', 0, 0, 0.15, 1500, QUIET_FRAMES]);
      p.frame(16);
      p.press();
      p.frame(3300);
      p.hud.dataset.x = '0.05';
      p.frame(3300);
      p.hud.dataset.x = '0.10';
      p.frame(3300);
      p.hud.dataset.x = '0.15';
      p.frame(3300);
      assert.equal(globalThis.stride.ended, 'walked');
    } finally {
      p.restore();
    }
  });

  it('ends quiet when the figure stands still for the quiet time and its frames', () => {
    const p = page();
    try {
      armStride(['stride', 0, 0, 0.15, 1500, QUIET_FRAMES]);
      p.frame(16);
      p.press();
      for (let frame = 0; frame < QUIET_FRAMES; frame += 1) {
        p.frame(3300);
        assert.equal(globalThis.stride.done, frame === QUIET_FRAMES - 1);
      }
      assert.equal(globalThis.stride.ended, 'quiet');
      armStride(['stride', 0, 0, 0.15, 1500, QUIET_FRAMES]);
      p.frame(16);
      p.press();
      for (let frame = 0; frame < 93; frame += 1) p.frame(16);
      assert.equal(globalThis.stride.done, false);
      p.frame(16);
      assert.equal(globalThis.stride.ended, 'quiet');
    } finally {
      p.restore();
    }
  });
});
