import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { exitTiming, longestGap } from './live-exit-timing.mjs';

const frames = (from, to, every) =>
  Array.from({ length: Math.floor((to - from) / every) + 1 }, (_, index) => from + index * every);

describe('the time of leaving Walk, from the click a person makes', () => {
  it("counts from A's click event, not from the click() call that waited for it", () => {
    const exit = exitTiming({
      called: 1000,
      click: 3400,
      frames: frames(900, 5000, 16),
      stopped: 3700,
      gone: { reason: 'removed', at: 3600 },
      released: 3410,
    });
    assert.equal(exit.clickAfter, 2400);
    assert.equal(exit.stopped, 300);
    assert.deepEqual(exit.gone, { reason: 'removed', at: 200 });
    assert.equal(exit.released, 10);
    assert.deepEqual(exit.slow, ['click late']);
  });

  it('names a page that drew no frame for a while around the click as frame-starved', () => {
    const exit = exitTiming({
      called: 1000,
      click: 1100,
      frames: [...frames(800, 1000, 16), 1700, ...frames(1716, 3000, 16)],
      stopped: 1500,
      gone: undefined,
      released: 1150,
    });
    assert.equal(exit.gap, 708);
    assert.deepEqual(exit.slow, ['frame-starved']);
    assert.equal(exit.gone, undefined);
  });

  it('names a release sent late, or never, after a prompt click', () => {
    const late = exitTiming({
      called: 0,
      click: 50,
      frames: frames(0, 2000, 16),
      stopped: 1800,
      gone: { reason: 'removed', at: 1700 },
      released: 1450,
    });
    assert.equal(late.released, 1400);
    assert.deepEqual(late.slow, ['slow release']);
    const never = exitTiming({
      called: 0,
      click: 50,
      frames: [],
      stopped: null,
      gone: undefined,
      released: null,
    });
    assert.equal(never.stopped, null);
    assert.deepEqual(never.slow, ['slow release']);
  });

  it('falls back to the click() call when the click event never came', () => {
    const exit = exitTiming({
      called: 500,
      click: null,
      frames: frames(0, 2000, 16),
      stopped: 900,
      gone: undefined,
      released: 600,
    });
    assert.equal(exit.clickAfter, null);
    assert.equal(exit.stopped, 400);
    assert.deepEqual(exit.slow, ['click late']);
  });

  it('counts the frame gaps that touch the time from the click() call to just after the click', () => {
    const list = [0, 900, 1000, 1016, 1032, 3000];
    assert.equal(longestGap(list, 1000, 1020), 100);
    assert.equal(longestGap(list, 1000, 1500), 1968);
  });
});
