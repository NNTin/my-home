import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { AGENT_STATES, missingStates, pickSpots } from './live-agents-check.mjs';

const spot = (id, activity, x, levelId = 'ground-floor', posture = 'stand') => ({
  id,
  levelId,
  elevation: levelId === 'ground-floor' ? 0 : 2.75,
  at: { x, z: 0 },
  yaw: 0,
  posture,
  activity,
  capacity: 1,
});

describe("the live check's agent", () => {
  it('stands at a wait spot of the arrival floor and walks to its farthest desk', () => {
    const picked = pickSpots([
      spot('attic-arrival', 'arrive', 0, 'first-floor'),
      spot('reception-arrival', 'arrive', 0),
      spot('reception-wait', 'wait', 1),
      spot('near-desk', 'code', 2, 'ground-floor', 'sit'),
      spot('far-desk', 'code', 9, 'ground-floor', 'sit'),
      spot('attic-desk', 'code', 20, 'first-floor', 'sit'),
    ]);
    assert.deepEqual(
      [picked?.arrive.id, picked?.stand.id, picked?.desk.id],
      ['reception-arrival', 'reception-wait', 'far-desk'],
    );
  });

  it('has no agent to move in a home without an arrival, a wait spot or a desk', () => {
    assert.equal(pickSpots([spot('reception-wait', 'wait', 1)]), undefined);
    assert.equal(pickSpots([spot('arrival', 'arrive', 0), spot('wait', 'wait', 1)]), undefined);
  });

  it('passes only when the figure stood, walked and left', () => {
    assert.deepEqual(AGENT_STATES, ['stand', 'walk', 'leave']);
    assert.deepEqual(
      missingStates(['stand', 'type', 'stand', 'walk', 'type', 'leave', 'gone']),
      [],
    );
    assert.deepEqual(missingStates(['stand', 'type', 'leave', 'gone']), ['walk']);
    assert.deepEqual(missingStates(['', 'gone']), ['stand', 'walk', 'leave']);
  });
});
