import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { stillMeasured, walkTiers, walkTiersDetail } from './walk-tiers.mjs';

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
        'frames +1, held frames +0, compile runs +0, last still 2400 ms (1 stills), median frame 33 ms',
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

  it('starts the walk only once the settled view has measured its still', () => {
    assert.equal(stillMeasured(undefined), false);
    assert.equal(stillMeasured(perf(10, 0, 1, undefined, 0)), false);
    assert.equal(stillMeasured(perf(10, 0, 1, 1800, 1)), true);
    const page = `(${stillMeasured})(${JSON.stringify(perf(10, 0, 1, 1800, 1))})`;
    assert.equal(new Function(`return ${page}`)(), true);
  });
});
