import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('./stamp-chart-digests.py', import.meta.url));

describe('stamp-chart-digests.py', () => {
  it('prints its usage with --help and exits 0', () => {
    const result = spawnSync('python3', ['-I', script, '--help'], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    assert.match(
      result.stdout,
      /^Usage: stamp-chart-digests\.py API_DIGEST WEB_DIGEST RENDER_DIGEST MASKS_DIGEST \[VALUES_FILE\]$/m,
    );
  });

  it('stamps the four images of the chart, each with its own digest, and refuses one too few', () => {
    const work = mkdtempSync(path.join(tmpdir(), 'stamp-'));
    const values = path.join(work, 'values.yaml');
    try {
      copyFileSync(new URL('../charts/my-home/values.yaml', import.meta.url), values);
      const digests = ['a', 'b', 'c', 'd'].map((digit) => `sha256:${digit.repeat(64)}`);
      /** @param {string[]} args */
      const stamp = (args) => spawnSync('python3', ['-I', script, ...args], { encoding: 'utf8' });
      assert.notEqual(stamp([...digests.slice(0, 3), values]).status, 0);
      const result = stamp([...digests, values]);
      assert.equal(result.status, 0, result.stderr);
      const stamped = [
        ...readFileSync(values, 'utf8').matchAll(/my-home-(\w+)\n {4}digest: "(.+)"/g),
      ].map(([, role, digest]) => [role, digest]);
      assert.deepEqual(stamped, [
        ['api', digests[0]],
        ['web', digests[1]],
        ['render', digests[2]],
        ['masks', digests[3]],
      ]);
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  });
});
