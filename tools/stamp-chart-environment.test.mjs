import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('./stamp-chart-environment.py', import.meta.url));
const chartValues = fileURLToPath(new URL('../charts/my-home/values.yaml', import.meta.url));
const run = (...args) => spawnSync('python3', ['-I', script, ...args], { encoding: 'utf8' });
const copy = (text = readFileSync(chartValues, 'utf8')) => {
  const file = join(mkdtempSync(join(tmpdir(), 'my-home-stamp-')), 'values.yaml');
  writeFileSync(file, text);
  return file;
};

describe('stamp-chart-environment.py', () => {
  it('prints its usage with --help and exits 0', () => {
    const result = run('--help');
    assert.equal(result.status, 0, result.stderr);
    assert.match(
      result.stdout,
      /^Usage: stamp-chart-environment\.py staging\|production \[VALUES_FILE\]$/m,
    );
  });

  for (const environment of ['staging', 'production'])
    it(`stamps ${environment} into the chart's values`, () => {
      const file = copy();
      const result = run(environment, file);
      assert.equal(result.status, 0, result.stderr);
      const lines = readFileSync(file, 'utf8').split('\n');
      assert.deepEqual(
        lines.filter((line) => line.startsWith('environment:')),
        [`environment: ${environment}`],
      );
    });

  it('refuses another environment, and values that are stamped already', () => {
    const file = copy();
    assert.notEqual(run('development', file).status, 0);
    assert.notEqual(run(file).status, 0);
    assert.equal(run('staging', file).status, 0);
    const again = run('production', file);
    assert.notEqual(again.status, 0);
    assert.match(again.stderr, /Expected one empty top-level "environment"/);
    assert.match(readFileSync(file, 'utf8'), /^environment: staging$/m);
  });
});
