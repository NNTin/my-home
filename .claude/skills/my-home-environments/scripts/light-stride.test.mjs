import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { readFileSync } from 'node:fs';
import {
  armStride,
  QUIET_FRAMES,
  STILL_FRAMES,
  stillWithin,
  stopLine,
  WALK_FRAME_MS,
} from './light-stride.mjs';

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
      stopLine({ ...stop, ended: { how: 'quiet', gap: 1.84, pushed: 2 } }, -0.055),
      'stop  -0.055 m past the door, brightness 0.291, light 0.0971, while moving 0.291, 3 frames, lamp light 0.00, stride quiet, pushed after 2 frames, longest frame 1.84 s, after 25 s',
    );
  });

  it('says, for a quiet stride, where the pad was pressed and pushed and how far the figure turned', () => {
    const ended = {
      how: 'quiet',
      gap: 1.75,
      pushed: 2,
      moves: 2,
      pressAt: [-21, 0],
      pushAt: [-21, 8],
      turned: 0.4,
    };
    assert.equal(
      stopLine({ ...stop, ended }, 0.255),
      "stop  0.255 m past the door, brightness 0.291, light 0.0971, while moving 0.291, 3 frames, lamp light 0.00, stride quiet, pushed after 2 frames, longest frame 1.75 s, pressed at (-21, 0) px from the pad's centre, 2 pushes, the last to (-21, 8) px, turned 0.400 rad, after 25 s",
    );
    assert.doesNotMatch(
      stopLine({ ...stop, ended: { ...ended, how: 'walked' } }, 0.255),
      /pressed at/,
    );
  });

  it('says nothing of a stride before the first one', () => {
    assert.equal(
      stopLine({ ...stop, moving: undefined }, -0.355),
      'stop  -0.355 m past the door, brightness 0.291, light 0.0971, no frame while moving, 3 frames, lamp light 0.00, after 25 s',
    );
  });

  it("tells the eye's adaptation at a settled stop, when the page reads it out", () => {
    const eye = { seen: -6.2, key: -2.47, target: 0.61, adapted: 0.6 };
    assert.equal(
      stopLine({ ...stop, moving: undefined, settled: { eye } }, -0.355),
      'stop  -0.355 m past the door, brightness 0.291, light 0.0971, eye: seen -6.20 st, key -2.47 st, target 0.61 st, adapted 0.60 st, no frame while moving, 3 frames, lamp light 0.00, after 25 s',
    );
  });
});

function page() {
  const frames = [];
  const hud = { dataset: { x: '0.00', z: '0.00' } };
  const listeners = {};
  const pad = {
    getBoundingClientRect: () => ({ left: 100, top: 700, width: 88, height: 88 }),
    addEventListener: (type, run) => {
      listeners[type] = run;
    },
    removeEventListener: (type, run) => {
      if (listeners[type] === run) delete listeners[type];
    },
    dispatchEvent: () => {},
  };
  let clock = 0;
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'performance');
  const attributes = {};
  globalThis.document = {
    querySelector: (selector) => (selector === '.joystick' ? pad : hud),
    documentElement: { getAttribute: (name) => attributes[name] ?? null },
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
    attributes,
    press: (e) => listeners.pointerdown?.(e),
    push: (e) => listeners.pointermove?.(e),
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
  it('records where the pad was pressed and pushed, how often, and how far the figure turned', () => {
    const p = page();
    try {
      p.hud.dataset.yaw = '1.500';
      armStride(['stride', 0, 0, 0.15, 1500, QUIET_FRAMES, WALK_FRAME_MS]);
      p.frame(16);
      p.press({ clientX: 123, clientY: 744 });
      p.push({ clientX: 123, clientY: 748 });
      p.push({ clientX: 123, clientY: 752 });
      p.frame(1750);
      p.hud.dataset.yaw = '1.900';
      for (let frame = 0; frame < 5; frame += 1) p.frame(1750);
      const stride = globalThis.stride;
      assert.equal(stride.ended, 'quiet');
      assert.deepEqual(
        { pressAt: stride.pressAt, pushAt: stride.pushAt, moves: stride.moves },
        { pressAt: [-21, 0], pushAt: [-21, 8], moves: 2 },
      );
      assert.ok(Math.abs(stride.turned - 0.4) < 1e-9);
    } finally {
      p.restore();
    }
  });

  it('waits for frames to move the figure when each frame takes longer than the quiet time', () => {
    const p = page();
    try {
      armStride(['stride', 0, 0, 0.15, 1500, QUIET_FRAMES, WALK_FRAME_MS]);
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

  it('counts its quiet from the push, which a busy page delivers frames after the press', () => {
    const p = page();
    try {
      armStride(['stride', 0, 0, 0.15, 1500, QUIET_FRAMES, WALK_FRAME_MS]);
      p.frame(16);
      p.push();
      p.press();
      p.frame(1600);
      p.push();
      p.frame(1600);
      p.frame(1600);
      p.push();
      p.frame(1600);
      assert.equal(globalThis.stride.done, false);
      p.hud.dataset.x = '0.07';
      p.frame(1600);
      p.hud.dataset.x = '0.15';
      p.frame(1600);
      assert.equal(globalThis.stride.ended, 'walked');
      assert.equal(globalThis.stride.pushed, 3);
    } finally {
      p.restore();
    }
  });

  it('ends quiet when the figure stands still for the quiet time of walking and its frames', () => {
    const p = page();
    try {
      armStride(['stride', 0, 0, 0.15, 1500, QUIET_FRAMES, WALK_FRAME_MS]);
      p.frame(16);
      p.press();
      const frames = 1500 / WALK_FRAME_MS;
      for (let frame = 0; frame < frames; frame += 1) {
        p.frame(3300);
        assert.equal(globalThis.stride.done, frame === frames - 1);
      }
      assert.equal(globalThis.stride.ended, 'quiet');
      armStride(['stride', 0, 0, 0.15, 1500, QUIET_FRAMES, WALK_FRAME_MS]);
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

describe('a stride of the light check on a page of frames of seconds', () => {
  it('does not end quiet on one long frame after the push, in which the app walks a quarter of a second', () => {
    const p = page();
    try {
      armStride(['stride', 0, 0, 0.15, 1500, QUIET_FRAMES, WALK_FRAME_MS]);
      p.frame(16);
      p.press({ clientX: 144, clientY: 744 });
      p.frame(6700);
      p.push({ clientX: 144, clientY: 740 });
      p.push({ clientX: 144, clientY: 736 });
      p.frame(16);
      p.frame(16);
      p.frame(6750);
      assert.equal(globalThis.stride.done, false);
      p.hud.dataset.x = '0.07';
      p.frame(6700);
      p.frame(6700);
      p.hud.dataset.x = '0.15';
      p.frame(6700);
      assert.equal(globalThis.stride.ended, 'walked');
    } finally {
      p.restore();
    }
  });

  it('says for how many frames and how much walking a quiet stride saw no move', () => {
    const ended = {
      how: 'quiet',
      gap: 6.75,
      pushed: 2,
      moves: 2,
      pressAt: [0, 0],
      pushAt: [0, -8],
      turned: 0,
      still: 6,
      walking: 1.5,
    };
    assert.match(
      stopLine({ ...stop, ended }, -0.055),
      /turned 0\.000 rad, unmoved for 6 frames and 1\.50 s of walking, after 25 s$/,
    );
  });

  it('counts a frame as at most the walk step the app takes in one frame', () => {
    const app = readFileSync(
      new URL('../../../../apps/web/src/walk/useWalk.ts', import.meta.url),
      'utf8',
    );
    const seconds = Number(/const MAX_FRAME_SECONDS = ([\d.]+);/.exec(app)?.[1]);
    assert.equal(WALK_FRAME_MS, seconds * 1000);
  });
});

describe('the light check’s wait for the figure to stand still', () => {
  const outcome = (promise) => {
    let value;
    promise.then((result) => {
      value = result;
    });
    return () => value;
  };
  const settle = () => new Promise((resolve) => setImmediate(resolve));

  it('counts frames, not time: with frames of 10 s it waits for the frame the figure stands still in', async () => {
    const p = page();
    try {
      p.attributes['data-app-figure'] = 'moving';
      const read = outcome(stillWithin([STILL_FRAMES]));
      p.frame(10_000);
      p.frame(10_000);
      await settle();
      assert.equal(read(), undefined);
      p.attributes['data-app-figure'] = 'still';
      p.frame(10_000);
      await settle();
      assert.deepEqual(read(), { still: true, frames: 3 });
    } finally {
      p.restore();
    }
  });

  it('gives up after its frames when the figure keeps moving, however short they are', async () => {
    const p = page();
    try {
      p.attributes['data-app-figure'] = 'moving';
      const read = outcome(stillWithin([STILL_FRAMES]));
      for (let frame = 0; frame < STILL_FRAMES - 1; frame += 1) p.frame(16);
      await settle();
      assert.equal(read(), undefined);
      p.frame(16);
      await settle();
      assert.deepEqual(read(), { still: false, frames: STILL_FRAMES });
    } finally {
      p.restore();
    }
  });

  it('is done at once when the figure already stands still', async () => {
    const p = page();
    try {
      p.attributes['data-app-figure'] = 'still';
      assert.deepEqual(await stillWithin([STILL_FRAMES]), { still: true, frames: 0 });
    } finally {
      p.restore();
    }
  });
});
