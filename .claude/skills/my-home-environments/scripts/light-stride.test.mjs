import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { stopLine } from './light-stride.mjs';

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
