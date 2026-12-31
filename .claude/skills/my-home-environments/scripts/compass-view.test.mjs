import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { readView, sensorsOn, viewIs } from './compass-view.mjs';

const page = ({ notice, still = false, sent } = {}) => {
  const hud = {
    dataset: {
      yaw: String(-Math.PI / 2),
      pitch: String(Math.PI / 9),
      x: '1.5',
      z: '-2',
      mode: 'manual',
    },
  };
  const doc = {
    querySelector: (selector) =>
      selector === '[data-testid=walk-hud]'
        ? hud
        : selector === '.walk-bar .walk-notice' && notice !== undefined
          ? { textContent: notice }
          : null,
    documentElement: {
      getAttribute: (name) => (name === 'data-app-figure' && still ? 'still' : null),
    },
  };
  return [doc, sent === undefined ? {} : { __sent: sent }];
};

describe('the compass smoke reads the view', () => {
  it('reads heading, pitch, place and mode from the walk HUD', () => {
    const view = readView(...page({ still: true }));
    assert.ok(Math.abs(view.heading - 90) < 1e-9);
    assert.ok(Math.abs(view.pitch - 20) < 1e-9);
    assert.deepEqual([view.x, view.z, view.mode, view.still], [1.5, -2, 'manual', true]);
  });

  it('shows the notice and the events it sent, so a view stuck in By hand names why', () => {
    const silent = 'No motion sensor data from this device. Drag the view to look around.';
    const view = readView(...page({ notice: silent, sent: 41 }));
    assert.equal(view.notice, silent);
    assert.equal(view.sent, 41);
    assert.deepEqual([readView(...page()).notice, readView(...page()).sent], ['', 0]);
  });

  it('has no view without the walk HUD', () => {
    const doc = { querySelector: () => null };
    assert.equal(readView(doc, {}), undefined);
  });

  it('matches a view by heading across north, pitch, mode and stillness', () => {
    const view = { heading: 359, pitch: -20, x: 0, z: 0, mode: 'sensors', still: true };
    assert.ok(viewIs({ heading: [1, 3], pitch: [-19, 3], mode: 'sensors', still: true }, view));
    assert.ok(!viewIs({ heading: [5, 3] }, view));
    assert.ok(!viewIs({ mode: 'manual' }, view));
    assert.ok(!viewIs({ still: true }, { ...view, still: false }));
    assert.ok(!viewIs({ mode: 'sensors' }, undefined));
  });
});

describe('the compass smoke turns Sensor mode on', () => {
  it('streams the orientation first, then taps Sensors, so the no-data fallback never sees silence', async () => {
    const calls = [];
    const s = {
      stream: async (type, init) => calls.push(['stream', type, init.webkitCompassHeading]),
      mode: (name) => ({ click: async () => calls.push(['click', String(name)]) }),
    };
    await sensorsOn(s, 'deviceorientation', { webkitCompassHeading: 120 });
    assert.deepEqual(calls, [
      ['stream', 'deviceorientation', 120],
      ['click', '/Sensors/'],
    ]);
  });
});
