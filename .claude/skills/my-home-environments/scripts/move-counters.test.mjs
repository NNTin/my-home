import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  admittedAt,
  firstFrames,
  gpuAdded,
  gpuBetween,
  gpuTold,
  moveTold,
  movesSince,
  starved,
} from './move-counters.mjs';
import {
  DRAG_BEHIND_DRAG,
  DRAG_BEHIND_REST,
  WALK_AT_ONCE,
  WALK_BEHIND_REST,
  WALK_BEHIND_REST_PHONE,
} from './move-records.mjs';

const times = (moving, rest, captures) => ({
  moving,
  refine: { frames: 1, ms: 30 },
  rest,
  captures,
});

describe('the moves the page counted', () => {
  it('are the moves started since the reading before, and none from a build before the counters', () => {
    const before = { moves: [{ ...WALK_AT_ONCE, n: 4 }] };
    const after = {
      moves: [
        { ...WALK_AT_ONCE, n: 4 },
        { ...WALK_AT_ONCE, n: 5 },
      ],
    };
    assert.deepEqual(
      movesSince(before, after).map((move) => move.n),
      [5],
    );
    assert.deepEqual(
      movesSince(undefined, after).map((move) => move.n),
      [4, 5],
    );
    assert.equal(movesSince(before, { frames: 3 }), undefined);
    assert.equal(admittedAt(WALK_BEHIND_REST_PHONE), 5088);
    assert.equal(admittedAt(WALK_BEHIND_REST), undefined);
  });

  it('starve a move only when its first frame waited for the GPU with no frame of a move on it', () => {
    assert.equal(starved(WALK_AT_ONCE), false);
    assert.equal(starved(WALK_BEHIND_REST), true);
    assert.equal(starved(WALK_BEHIND_REST_PHONE), true);
    assert.equal(starved(DRAG_BEHIND_REST), true);
    assert.equal(starved(DRAG_BEHIND_DRAG), false);
  });

  it('pass a first frame drawn at once or behind the frames of a move, and fail one held behind frames at rest', () => {
    assert.equal(firstFrames([WALK_AT_ONCE], 'fast').ok, true);
    assert.equal(firstFrames([DRAG_BEHIND_DRAG]).ok, true);
    assert.equal(firstFrames([WALK_BEHIND_REST_PHONE], 'fast').ok, false);
    assert.equal(firstFrames([WALK_BEHIND_REST], 'fast').ok, false);
    assert.equal(firstFrames([DRAG_BEHIND_REST]).ok, false);
    assert.equal(firstFrames([{ ...WALK_AT_ONCE, tier: 'beautiful' }], 'fast').ok, false);
    assert.equal(firstFrames([WALK_AT_ONCE, { ...DRAG_BEHIND_REST, n: 2 }]).ok, false);
    assert.deepEqual(firstFrames([], 'fast'), { ok: false, detail: 'no move started' });
  });

  it('tell each move’s turns, its holds and the frames on the GPU at its start', () => {
    assert.equal(
      moveTold(WALK_AT_ONCE),
      'walk: first frame in 1 turn, fast, held 0 for the GPU, 0 for a compile; 1 on the GPU at its start (at rest, drawing)',
    );
    assert.equal(
      moveTold(DRAG_BEHIND_REST),
      'drag: first frame in 114 turns, beautiful, held 113 for the GPU, 0 for a compile; 1 on the GPU at its start (at rest, 1960 ms), held for the GPU with no frame of a move on it',
    );
    assert.equal(
      moveTold(DRAG_BEHIND_DRAG),
      'drag: first frame in 9 turns, beautiful, held 8 for the GPU, 0 for a compile; 2 on the GPU at its start (moving, interactive, 1122.5 ms; moving, interactive, 1208 ms)',
    );
    assert.equal(
      moveTold({ ...WALK_BEHIND_REST, onGpu: [] }),
      'walk: no frame after 42 turns, held 42 for the GPU, 0 for a compile; none on the GPU at its start, held for the GPU with no frame of a move on it',
    );
  });

  it('tell the GPU time of a frame of each kind between two readings, and over several', () => {
    const before = times({ frames: 10, ms: 100 }, { frames: 0, ms: 0 }, { frames: 0, ms: 0 });
    const after = times({ frames: 14, ms: 148.4 }, { frames: 2, ms: 24 }, { frames: 1, ms: 61.3 });
    const between = gpuBetween(before, after);
    assert.equal(gpuTold(between), 'moving 4 × 12.1 ms, at rest 2 × 12.0 ms, captures 1 × 61.3 ms');
    assert.equal(
      gpuTold(gpuAdded([between, undefined, between])),
      'moving 8 × 12.1 ms, at rest 4 × 12.0 ms, captures 2 × 61.3 ms',
    );
    assert.equal(gpuTold(gpuBetween(after, after)), 'none measured');
    assert.equal(gpuTold(gpuBetween(undefined, undefined)), 'not measured');
    assert.equal(gpuTold(gpuAdded([undefined])), 'not measured');
  });
});
