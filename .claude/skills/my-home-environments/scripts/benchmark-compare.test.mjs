import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { comparisonOf, comparisonTable, readComparison } from './benchmark-compare.mjs';
import { FAST, fastRuns, job } from './benchmark-fixtures.mjs';

const side = (ms, commit) => ({
  ...job('desktop-fast', 'desktop', FAST, fastRuns(ms)),
  commit,
});

describe('a comparison of two commits on the same runner', () => {
  it('gives each cell the middle of the pairs\u2019 ratios and their range', () => {
    const [first, house] = comparisonOf(
      side([10, 14, 12], 'b'.repeat(40)),
      side([10, 10, 12], 'a'.repeat(40)),
    );
    assert.equal(first?.scene, 'fast-first');
    assert.equal(first?.pairs, 3);
    assert.deepEqual(first?.ratio.median, { value: 1, min: 1, max: 1.4 });
    assert.deepEqual(first?.ratio.p95, { value: 1, min: 1, max: 1.4 });
    assert.deepEqual(first?.before.median, { value: 10, min: 10, max: 12 });
    assert.deepEqual(first?.after.median, { value: 12, min: 10, max: 14 });
    assert.deepEqual(house?.ratio.median, { value: 1, min: 1, max: 1.4 });
  });

  it('pairs a run with the run of the same number', () => {
    const head = side([20, 30, 40]);
    const base = side([10, 10, 10]);
    head.runs = head.runs.map((record, index) => ({ ...record, run: index + 1 }));
    base.runs = base.runs.map((record, index) => ({ ...record, run: index + 1 })).slice(1);
    const [first] = comparisonOf(head, base);
    assert.equal(first?.pairs, 2);
    assert.deepEqual(first?.ratio.median, { value: 3.5, min: 3, max: 4 });
  });

  it('gives 1 with no spread for the same frames on both sides', () => {
    const cells = comparisonOf(side([10, 11, 12]), side([10, 11, 12]));
    for (const cell of cells) assert.deepEqual(cell.ratio.median, { value: 1, min: 1, max: 1 });
  });

  it('has no ratio where one side drew no frame time, and says n/a', () => {
    const base = side([10, 10, 10]);
    for (const record of base.runs) record.kept.runs[2].frameMs = [];
    const cells = comparisonOf(side([10, 10, 10]), base);
    const walk = cells.find((cell) => cell.scene === 'fast-walk');
    assert.equal(walk?.pairs, 0);
    assert.equal(walk?.ratio.median, undefined);
    assert.equal(walk?.before.median, undefined);
    assert.match(
      comparisonTable(cells),
      /\n\| desktop \| fast-walk \| n\/a \| 10\.0 ms \| n\/a \| n\/a \| 20\.0 ms \| n\/a \| 0 \|\n/,
    );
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
    const cells = readComparison(dir);
    assert.deepEqual(
      cells.map((cell) => `${cell.device} ${cell.scene} ${cell.ratio.median?.value}`),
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
    assert.match(
      text,
      /\n\| desktop \| fast-first \| 10\.0 ms \| 22\.0 ms \| 2\.000 \(2\.000–2\.200\) \| 20\.0 ms \| 44\.0 ms \| 2\.000 \(2\.000–2\.200\) \| 3 \|\n/,
    );
    assert.equal(comparisonTable([]), '');
  });
});
