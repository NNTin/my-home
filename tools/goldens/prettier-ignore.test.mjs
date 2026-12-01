import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));
const prettier = path.join(root, 'node_modules', '.bin', 'prettier');
const goldens = path.join(root, 'apps/web/src/catalog/__golden__');
const golden = path.join(
  goldens,
  readdirSync(goldens).find((file) => file.endsWith('.json')),
);

const ignoredFrom = (dir, file) => {
  const result = spawnSync(prettier, ['--file-info', path.relative(dir, file)], {
    cwd: dir,
    encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout).ignored;
};

describe('prettier and the goldens', () => {
  it('leaves the goldens alone from the repository root', () => {
    assert.equal(ignoredFrom(root, golden), true);
  });

  it('leaves them alone from apps/web too', () => {
    assert.equal(ignoredFrom(path.join(root, 'apps/web'), golden), true);
  });

  it("leaves the api's contract golden alone too", () => {
    const contract = path.join(root, 'apps/api/test/__golden__/mcp-tools.json');
    assert.equal(ignoredFrom(root, contract), true);
    assert.equal(ignoredFrom(path.join(root, 'apps/api'), contract), true);
  });

  it('still formats the files beside them', () => {
    const source = path.join(root, 'apps/web/src/catalog/golden.test.ts');
    assert.equal(ignoredFrom(path.join(root, 'apps/web'), source), false);
  });
});
