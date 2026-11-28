import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const shared = fileURLToPath(new URL('../../packages/shared/', import.meta.url));
const script = fileURLToPath(new URL('./fetch.mjs', import.meta.url));

describe('finishes fetch.mjs', () => {
  it('prints its usage with --help and exits 0', () => {
    const result = spawnSync('node_modules/.bin/tsx', [script, '--help'], {
      cwd: shared,
      encoding: 'utf8',
    });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /^ {2}pnpm finishes:fetch \[finish id \.\.\.\]/m);
  });
});
