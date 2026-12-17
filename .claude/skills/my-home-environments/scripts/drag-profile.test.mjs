import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  dragPath,
  FRAME_MS,
  intervals,
  MATERIAL_MS,
  runOf,
  spread,
  stats,
  table,
  verdict,
} from './drag-profile.mjs';

const report = (overrides = {}) => ({
  drags: 3,
  commits: 3,
  rebuilds: 3,
  static: [0.5, 0.3, 0.4],
  dynamic: [0.1, 0.1, 0.2],
  collision: [0.05, 0.05, 0.05],
  ...overrides,
});
const run = (staticMs) =>
  runOf({ report: report({ static: staticMs }), frames: 3, stamps: [0, 16, 33, 50] });

describe('the drag profile of the perf check', () => {
  it('drags one fixed diagonal path out and back, in whole millimetres, so a wall-snapped item slides', () => {
    const path = dragPath();
    assert.equal(path.length, 60);
    assert.deepEqual(path[14], [0.3, 0.3]);
    assert.deepEqual(path[44], [-0.3, -0.3]);
    assert.deepEqual(path.at(-1), [0, 0]);
    assert.ok(path.every(([x, z]) => x === z));
    assert.deepEqual(dragPath(), path);
  });

  it('takes median, p95 and max, skipping values that are not numbers', () => {
    assert.deepEqual(stats([3, 1, 2, NaN]), { n: 3, median: 2, p95: 3, max: 3 });
    assert.deepEqual(stats([]), { n: 0, median: null, p95: null, max: null });
    const many = Array.from({ length: 100 }, (_, i) => i + 1);
    assert.equal(stats(many).p95, 96);
  });

  it('reads frame times as the intervals between animation frames', () => {
    assert.deepEqual(intervals([0, 16, 40]), [16, 24]);
    assert.deepEqual(run([0.4]).frame, { n: 3, median: 17, p95: 17, max: 17 });
  });

  it('spreads a measure over the runs', () => {
    assert.deepEqual(spread([run([0.2]), run([0.9])], 'static', 'median'), { min: 0.2, max: 0.9 });
    assert.equal(spread([run([])], 'static', 'median'), null);
  });

  it('sets material at a tenth of a 60 Hz frame', () => {
    assert.equal(FRAME_MS, 1000 / 60);
    assert.ok(Math.abs(MATERIAL_MS - 1.667) < 0.001);
  });

  it('says go only when every run is material, no-go only when none comes near', () => {
    assert.equal(verdict([run([2, 2.1, 2.2]), run([1.8, 1.9, 3])]).decision, 'go');
    assert.equal(verdict([run([0.2, 0.3, 0.4]), run([0.3, 0.5, 1])]).decision, 'no-go');
    assert.equal(verdict([run([0.2, 0.3, 2.5])]).decision, 'inconclusive');
    assert.equal(verdict([run([2, 2, 2]), run([0.2, 0.2, 0.2])]).decision, 'inconclusive');
    assert.equal(verdict([run([])]).decision, 'inconclusive');
    assert.match(verdict([run([0.2])]).reason, /at most 0\.20 ms, stays below 1\.67 ms/);
  });

  it('prints one Markdown row per run under one header', () => {
    const lines = table([
      { label: 'desktop', kind: 'drag', runs: [run([0.4])] },
      { label: 'desktop', kind: 'control', runs: [run([])] },
    ]).split('\n');
    assert.equal(lines.length, 4);
    assert.equal(
      lines[2],
      '| desktop | drag 1 | 3 | 3 | 3 | 3 | 0.40 ms / 0.40 ms | 0.10 ms / 0.20 ms | 0.05 ms / 0.05 ms | 17.00 ms / 17.00 ms |',
    );
    assert.match(lines[3], /^\| desktop \| control 1 \|.*\| – \/ – \|/);
  });
});
