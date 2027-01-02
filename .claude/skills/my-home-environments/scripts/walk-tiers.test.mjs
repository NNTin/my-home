import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { WALK_AT_ONCE, WALK_BEHIND_REST, WALK_BEHIND_REST_PHONE } from './move-records.mjs';
import { walkTiers, walkTiersDetail, walkVerdict } from './walk-tiers.mjs';

const samples = (...marks) => marks.map(([mark, held = ''], i) => ({ at: i * 100, mark, held }));

const perf = (frames, heldFrames, compileRuns, stillMs, stills) => ({
  frames,
  heldFrames,
  compileRuns,
  stillMs,
  stills,
  medianFrameMs: 33.4,
});

describe('the tiers of a walk', () => {
  it("fails a walk whose frames all wait behind the settled view's still, and says how long and why", () => {
    const walk = samples(
      ['moving/beautiful', 'walk gpu'],
      ['moving/beautiful', 'walk gpu'],
      ['moving/beautiful', 'walk'],
    );
    const tiers = walkTiers(walk);
    assert.equal(tiers.ok, false);
    assert.equal(tiers.firstFastMs, undefined);
    assert.equal(
      walkTiersDetail(tiers, perf(100, 0, 1, 2400, 1), perf(101, 0, 1, 2400, 1)),
      'moving/beautiful ×3; no fast frame in 200 ms of walking; held by gpu, walk; ' +
        'frames +1, held frames +0, compile runs +0, last still 2400 ms (1 stills), median frame 33 ms, ' +
        'GPU time of a frame not measured',
    );
  });

  it('passes a walk that turns fast after the last beautiful frame and stays fast', () => {
    const tiers = walkTiers(
      samples(['moving/beautiful'], ['moving/fast'], ['moving/fast'], ['moving/fast']),
    );
    assert.equal(tiers.ok, true);
    assert.equal(tiers.firstFastMs, 100);
    assert.match(
      walkTiersDetail(tiers),
      /^moving\/beautiful ×1, moving\/fast ×3; the first fast frame after 100 ms of 300 ms; held by nothing; no perf readout$/,
    );
  });

  it('fails a walk that draws a beautiful frame again after a fast one', () => {
    const tiers = walkTiers(samples(['moving/fast'], ['moving/beautiful'], ['moving/fast']));
    assert.equal(tiers.ok, false);
    assert.equal(tiers.firstFastMs, 0);
  });

  it('fails a walk with no marks at all', () => {
    const tiers = walkTiers([]);
    assert.equal(tiers.ok, false);
    assert.match(walkTiersDetail(tiers), /^no marks; no fast frame in \? of walking/);
  });
});

const timed = (start, ...marks) => samples(...marks).map((s) => ({ ...s, t: start + s.at }));

const counted = (moves, gpu) => ({ ...perf(100, 0, 0, 2400, 1), moves, gpu });

const spent = (moving, rest) => ({
  moving: { frames: moving, ms: moving * 1200 },
  refine: { frames: 0, ms: 0 },
  rest: { frames: rest, ms: rest * 900 },
  captures: { frames: 0, ms: 0 },
});

describe('the walk on the move counters', () => {
  it('passes a walk whose first frame came at its first turn and whose marks stayed fast, and tells its GPU time', () => {
    const walk = timed(WALK_AT_ONCE.at, ['moving/fast'], ['moving/fast'], ['moving/fast']);
    const verdict = walkVerdict(
      walk,
      counted([], spent(10, 2)),
      counted([WALK_AT_ONCE], spent(13, 3)),
    );
    assert.equal(verdict.ok, true);
    assert.match(
      verdict.detail,
      /GPU time of a frame moving 3 × 1200\.0 ms, at rest 1 × 900\.0 ms; /,
    );
    assert.match(verdict.detail, /; walk: first frame in 1 turn, fast, held 0 for the GPU/);
  });

  it('fails a walk held for the GPU behind frames at rest though the window of its marks passed', () => {
    const at = WALK_BEHIND_REST_PHONE.at;
    const walk = timed(
      at,
      ['moving/beautiful'],
      ['moving/beautiful'],
      ['moving/fast'],
      ['moving/fast'],
    );
    assert.equal(walkTiers(walk).ok, true);
    const verdict = walkVerdict(walk, counted([]), counted([WALK_BEHIND_REST_PHONE]));
    assert.equal(verdict.ok, false);
    assert.match(
      verdict.detail,
      /held 7 for the GPU.*held for the GPU with no frame of a move on it$/,
    );
  });

  it('fails a walk whose first frame never came while frames at rest held both slots, as the window did', () => {
    const walk = timed(
      WALK_BEHIND_REST.at,
      ['moving/beautiful', 'walk gpu'],
      ['moving/beautiful', 'walk gpu'],
    );
    assert.equal(walkTiers(walk).ok, false);
    assert.equal(walkVerdict(walk, counted([]), counted([WALK_BEHIND_REST])).ok, false);
  });

  it('fails a walk whose marks turn beautiful after its first frame, and one that started no move', () => {
    const walk = timed(
      WALK_AT_ONCE.at,
      ['moving/fast'],
      ['moving/beautiful'],
      ['moving/beautiful'],
    );
    const turned = walkVerdict(walk, counted([]), counted([WALK_AT_ONCE]));
    assert.equal(turned.ok, false);
    assert.match(turned.detail, /; after its first frame moving\/beautiful$/);
    const none = walkVerdict(
      timed(0, ['moving/fast']),
      counted([WALK_AT_ONCE]),
      counted([WALK_AT_ONCE]),
    );
    assert.equal(none.ok, false);
    assert.match(none.detail, /; no move started$/);
  });

  it('keeps the window of the marks for a build before the move counters', () => {
    const before = perf(100, 0, 0, 2400, 1);
    const kept = walkVerdict(samples(['moving/beautiful'], ['moving/fast']), before, before);
    assert.equal(kept.ok, true);
    assert.match(kept.detail, /; a build before the move counters: the window kept$/);
    assert.equal(walkVerdict(samples(['moving/beautiful']), before, before).ok, false);
  });
});
