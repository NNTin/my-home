import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { settleReadout } from './settle-readout.mjs';

const reading = (over = {}) => ({
  at: 10_000,
  drawn: 100,
  asks: { governor: { count: 4, last: 9_000 }, 'live-layer': { count: 50, last: 9_900 } },
  camera: { moves: 7, last: 8_000, at: [1, 1.6, -2] },
  loop: { owed: 1, held: 'frame', state: 'settling', frameloop: 'demand' },
  ...over,
});

describe('the readout of a view that did not settle', () => {
  it('names who asked for frames during the wait, leaves out who did not, then the camera and the loop', () => {
    const before = reading({
      asks: { ...reading().asks, curtains: { count: 1, last: 9_500 } },
    });
    const after = reading({
      at: 250_000,
      drawn: 14_500,
      asks: {
        governor: { count: 6, last: 20_000 },
        'live-layer': { count: 14_350, last: 249_990 },
        rig: { count: 1, last: 12_000 },
        curtains: { count: 1, last: 9_500 },
      },
      camera: { moves: 7, last: 8_000, at: [1, 1.6, -2] },
    });
    assert.equal(
      settleReadout(before, after),
      'frames in the 240.0 s waited: 14400 drawn for 14303 named requests; ' +
        'asked by live-layer ×14300 (last 0.0 s before the end), governor ×2 (last 230.0 s before the end), ' +
        'rig ×1 (last 238.0 s before the end); ' +
        'camera moved in 0 frames, last 242.0 s before the end, at (1.00, 1.60, -2.00); ' +
        'loop: 1 frames owed, held frame, governor settling, frameloop demand',
    );
  });

  it('says a lamp bake holds the loop when no frame is owed', () => {
    const after = reading({
      loop: { owed: 0, held: 'frame', state: 'settling', frameloop: 'demand' },
    });
    assert.match(
      settleReadout(reading(), after),
      /loop: 0 frames owed \(no frame owed: a lamp bake\), held frame/,
    );
  });

  it('counts from the page opening when there was no reading before the wait', () => {
    const after = reading({ camera: { moves: 3, last: null, at: [0, 0, 0] }, asks: {} });
    assert.equal(
      settleReadout(null, after),
      'frames since the page opened: 100 drawn for 0 named requests; asked by none; ' +
        'camera moved in 3 frames, last never, at (0.00, 0.00, 0.00); ' +
        'loop: 1 frames owed, held frame, governor settling, frameloop demand',
    );
  });

  it('says so when the page gives no readout', () => {
    assert.equal(settleReadout(reading(), null), 'the page gives no frame readout');
  });
});
