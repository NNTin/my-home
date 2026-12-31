import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import {
  comparisonOf,
  comparisonTable,
  LEAST_FRAME_TIMES,
  LEAST_WALK_FRAME_TIMES,
  readComparison,
} from './benchmark-compare.mjs';
import { FAST, fastRuns, job } from './benchmark-fixtures.mjs';

const side = (ms, commit) => ({
  ...job('desktop-fast', 'desktop', FAST, fastRuns(ms)),
  commit,
});
const cellOf = (cells, scene) => cells.find((cell) => cell.scene === scene);
const walkFrames = (job, frames) => {
  for (const record of job.runs) record.kept.runs[2].frameMs = [...frames];
  return job;
};

describe('a comparison of two commits on the same runner', () => {
  it('gives a scene the middle of the pairs\u2019 ratios of their medians, and their range', () => {
    const cells = comparisonOf(
      side([10, 14, 12], 'b'.repeat(40)),
      side([10, 10, 12], 'a'.repeat(40)),
    );
    const first = cellOf(cells, 'fast-first');
    assert.equal(first?.statistic, 'median');
    assert.equal(first?.verdict, 'measured');
    assert.equal(first?.pairs, 3);
    assert.deepEqual(first?.ratio?.time, { value: 1, min: 1, max: 1.4 });
    assert.deepEqual(first?.ratio?.p95, { value: 1, min: 1, max: 1.4 });
    assert.deepEqual(first?.before.time, { value: 10, min: 10, max: 12 });
    assert.deepEqual(first?.after.time, { value: 12, min: 10, max: 14 });
  });

  it('gives a walk the ratio of its mean frame time, the window\u2019s time over its frames', () => {
    const head = walkFrames(side([10, 10, 10]), [1, 1, 1, 1, 16]);
    const base = walkFrames(side([10, 10, 10]), [1, 1, 1, 1, 1]);
    const walk = cellOf(comparisonOf(head, base), 'fast-walk');
    assert.equal(walk?.statistic, 'mean');
    assert.deepEqual(walk?.before.time, { value: 1, min: 1, max: 1 });
    assert.deepEqual(walk?.after.time, { value: 4, min: 4, max: 4 });
    assert.deepEqual(walk?.ratio?.time, { value: 4, min: 4, max: 4 });
  });

  it('pairs a run with the run of the same number', () => {
    const head = side([20, 30, 40]);
    const base = side([10, 10, 10]);
    head.runs = head.runs.map((record, index) => ({ ...record, run: index + 1 }));
    base.runs = base.runs.map((record, index) => ({ ...record, run: index + 1 })).slice(1);
    const first = cellOf(comparisonOf(head, base), 'fast-first');
    assert.equal(first?.pairs, 2);
    assert.deepEqual(first?.ratio?.time, { value: 3.5, min: 3, max: 4 });
  });

  it('gives 1 with no spread for the same frames on both sides', () => {
    for (const cell of comparisonOf(side([10, 11, 12]), side([10, 11, 12])))
      assert.deepEqual(cell.ratio?.time, { value: 1, min: 1, max: 1 });
  });

  it(`gives no verdict where a run of either side has fewer than ${LEAST_FRAME_TIMES} frame times`, () => {
    for (const [head, base] of [
      [
        [5, 5, 5],
        [5, 5],
      ],
      [
        [5, 5],
        [5, 5, 5],
      ],
      [[5, 5, 5], []],
    ]) {
      const headJob = walkFrames(side([10, 10, 10]), head);
      const baseJob = walkFrames(side([10, 10, 10]), base);
      baseJob.runs[0].kept.runs[2].frameMs = [5, 5, 5];
      const cells = comparisonOf(headJob, baseJob);
      const walk = cellOf(cells, 'fast-walk');
      assert.equal(walk?.verdict, 'too few frames');
      assert.equal(walk?.ratio, undefined);
      assert.equal(JSON.parse(JSON.stringify(walk)).verdict, 'too few frames');
      assert.ok(!('ratio' in JSON.parse(JSON.stringify(walk))));
      assert.equal(cellOf(cells, 'fast-first')?.verdict, 'measured');
      assert.match(
        comparisonTable(cells),
        /\n\| desktop \| fast-walk \| mean \| [^|]+ \| [^|]+ \| too few frames, no verdict \| [^|]+ \| [^|]+ \| too few frames, no verdict \| 3 \|\n/,
      );
    }
    const none = { ...side([10, 10, 10]), runs: [] };
    assert.equal(
      cellOf(comparisonOf(side([10, 10, 10]), none), 'fast-first')?.verdict,
      'too few frames',
    );
  });

  it(`asks a walk for ${LEAST_WALK_FRAME_TIMES} frame times a run on both sides, and a view for ${LEAST_FRAME_TIMES}`, () => {
    const verdictOf = (head, base) => {
      const headJob = walkFrames(side([10, 10, 10]), head);
      const baseJob = walkFrames(side([10, 10, 10]), base);
      return cellOf(comparisonOf(headJob, baseJob), 'fast-walk')?.verdict;
    };
    assert.equal(verdictOf([12306, 21776, 10860], [12123, 10934, 11586]), 'too few frames');
    assert.equal(verdictOf([5, 5, 5, 5], [5, 5, 5, 5, 5]), 'too few frames');
    assert.equal(verdictOf([5, 5, 5, 5, 5], [5, 5, 5, 5]), 'too few frames');
    assert.equal(verdictOf([5, 5, 5, 5, 5], [5, 5, 5, 5, 5]), 'measured');
    const view = side([10, 10, 10]);
    for (const record of view.runs) record.kept.runs[0].frameMs = [5, 5, 5];
    assert.equal(cellOf(comparisonOf(view, view), 'fast-first')?.verdict, 'measured');
  });

  it('reads the pairs of each job that has a base.json beside its job.json, by device and scene', () => {
    const dir = mkdtempSync(join(tmpdir(), 'compare-'));
    const write = (name, file, value) => {
      mkdirSync(join(dir, name), { recursive: true });
      writeFileSync(join(dir, name, file), JSON.stringify(value));
    };
    const phone = { ...side([10, 10, 10]), job: 'phone-fast', device: 'phone' };
    write('benchmark-phone-fast', 'job.json', phone);
    write('benchmark-phone-fast', 'base.json', { ...phone, commit: 'a' });
    write('benchmark-desktop-fast', 'job.json', side([20, 20, 20], 'b'));
    write('benchmark-desktop-fast', 'base.json', side([10, 10, 10], 'a'));
    write('benchmark-desktop-what-ifs', 'job.json', side([10, 10, 10]));
    assert.deepEqual(
      readComparison(dir).map((cell) => `${cell.device} ${cell.scene} ${cell.ratio?.time.value}`),
      [
        'desktop fast-first 2',
        'desktop fast-house 2',
        'desktop fast-walk 2',
        'phone fast-first 1',
        'phone fast-house 1',
        'phone fast-walk 1',
      ],
    );
    assert.deepEqual(readComparison(join(dir, 'none')), []);
  });

  it('prints the table, and nothing without a comparison', () => {
    const text = comparisonTable(
      comparisonOf(side([20, 22, 24], 'b'.repeat(40)), side([10, 10, 12], 'a'.repeat(40))),
    );
    assert.match(
      text,
      /^### Before → after on the same runner\n\nBefore: `aaaaaaa`; after: `bbbbbbb`\./,
    );
    assert.match(text, /before first in odd runs and after first in even ones/);
    assert.match(
      text,
      /\n\| desktop \| fast-first \| median \| 10\.0 ms \| 22\.0 ms \| 2\.000 \(2\.000–2\.200\) \| 20\.0 ms \| 44\.0 ms \| 2\.000 \(2\.000–2\.200\) \| 3 \|\n/,
    );
    assert.match(
      text,
      /\n\| desktop \| fast-walk \| mean \| 11\.0 ms \| 24\.2 ms \| 2\.000 \(2\.000–2\.200\) \|/,
    );
    assert.equal(comparisonTable([]), '');
  });
});
