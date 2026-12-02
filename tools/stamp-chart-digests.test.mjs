import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('./stamp-chart-digests.py', import.meta.url));

describe('stamp-chart-digests.py', () => {
  it('prints its usage with --help and exits 0', () => {
    const result = spawnSync('python3', ['-I', script, '--help'], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    assert.match(
      result.stdout,
      /^Usage: stamp-chart-digests\.py API_DIGEST WEB_DIGEST RENDER_DIGEST \[VALUES_FILE\]$/m,
    );
  });
});
