import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, beforeEach, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { BASELINE, covered, update } from './check-comments.mjs';

const script = fileURLToPath(new URL('./check-comments.mjs', import.meta.url));
const work = mkdtempSync(path.join(tmpdir(), 'check-comments-'));
after(() => rmSync(work, { recursive: true, force: true }));

const write = (file, text) => {
  mkdirSync(path.dirname(path.join(work, file)), { recursive: true });
  writeFileSync(path.join(work, file), text);
};
const git = (...args) => spawnSync('git', args, { cwd: work, encoding: 'utf8' });
const run = (...args) => {
  git('add', '-A');
  return spawnSync(process.execPath, [script, ...args], { cwd: work, encoding: 'utf8' });
};
const baseline = () => JSON.parse(readFileSync(path.join(work, BASELINE), 'utf8'));

const START = {
  'apps/web/src/a.ts': 'export const a = 1;\n// One.\n// Two.\n',
  'tools/b.sh': '#!/usr/bin/env bash\n# Three.\necho "# not one"\n',
  'apps/web/src/clean.css': '.a { color: #fff; }\n',
};

beforeEach(() => {
  rmSync(work, { recursive: true, force: true });
  mkdirSync(work);
  git('init', '-q');
  for (const [file, text] of Object.entries(START)) write(file, text);
  const created = run('--create');
  assert.equal(created.status, 0, created.stderr);
});

describe('the baseline', () => {
  it('holds each file with its count, sorted, one line per file', () => {
    assert.equal(
      readFileSync(path.join(work, BASELINE), 'utf8'),
      '{\n  "apps/web/src/a.ts": 2,\n  "tools/b.sh": 1\n}\n',
    );
    assert.equal(run().status, 0);
  });

  it('fails on one more than the baseline and names the file and the line', () => {
    write('apps/web/src/a.ts', `${START['apps/web/src/a.ts']}// Four.\n`);
    const result = run();
    assert.equal(result.status, 1);
    assert.match(result.stderr, /apps\/web\/src\/a\.ts:4 {2}No comments\./);
    assert.match(result.stderr, /apps\/web\/src\/a\.ts: 3 comments, the baseline allows 2/);
  });

  it('fails on one fewer and asks for --update', () => {
    write('tools/b.sh', '#!/usr/bin/env bash\necho done\n');
    const result = run();
    assert.equal(result.status, 1);
    assert.match(
      result.stderr,
      /tools\/b\.sh: 0 comments, the baseline says 1: lower the baseline: `pnpm lint:comments --update`/,
    );
  });

  it('fails on a new file with one comment', () => {
    write('apps/web/src/c.css', '/* A note. */\n.c {}\n');
    const result = run();
    assert.equal(result.status, 1);
    assert.match(result.stderr, /apps\/web\/src\/c\.css:1 /);
  });

  it('fails on a new reference in a test title', () => {
    write(
      'apps/web/src/a.test.ts',
      "import { it } from 'vitest';\nit('keeps the step (#63)', () => {});\n",
    );
    const result = run();
    assert.equal(result.status, 1);
    assert.match(
      result.stderr,
      /a\.test\.ts:2 {2}No issue or pull request reference in a test title/,
    );
  });

  it('fails on a reference in a comment where the baseline allows the comment', () => {
    write('apps/web/src/a.ts', 'export const a = 1;\n// One.\n// Two (#63).\n');
    write('tools/b.sh', '#!/usr/bin/env bash\n# Three, PR 4.\necho "# not one"\n');
    const result = run();
    assert.equal(result.status, 1);
    assert.match(result.stderr, /apps\/web\/src\/a\.ts:3 {2}No issue or pull request reference/);
    assert.match(result.stderr, /tools\/b\.sh:2 {2}No issue or pull request reference/);
    assert.match(result.stderr, /2 issue or pull request references: no baseline allows one/);
  });

  it('never counts a reference in the baseline', () => {
    write('apps/web/src/a.ts', 'export const a = 1;\n// One.\n// Two (#63).\n');
    assert.equal(run('--update').status, 0);
    assert.deepEqual(baseline(), { 'apps/web/src/a.ts': 1, 'tools/b.sh': 1 });
    assert.equal(run().status, 1);
  });

  it('lowers a count with --update, and removes a file that has none', () => {
    write('apps/web/src/a.ts', 'export const a = 1;\n// One.\n');
    write('tools/b.sh', '#!/usr/bin/env bash\n');
    assert.equal(run('--update').status, 0);
    assert.deepEqual(baseline(), { 'apps/web/src/a.ts': 1 });
    assert.equal(run().status, 0);
  });

  it('never raises a count with --update', () => {
    write('apps/web/src/a.ts', `${START['apps/web/src/a.ts']}// Four.\n`);
    write('tools/b.sh', '#!/usr/bin/env bash\n');
    const result = run('--update');
    assert.equal(result.status, 1);
    assert.match(result.stderr, /never raises a count[\s\S]*apps\/web\/src\/a\.ts/);
    assert.deepEqual(baseline(), { 'apps/web/src/a.ts': 2, 'tools/b.sh': 1 });
  });

  it('never adds a file with --update when the total rises', () => {
    write('apps/web/src/c.css', '/* A note. */\n');
    const result = run('--update');
    assert.equal(result.status, 1);
    assert.match(result.stderr, /apps\/web\/src\/c\.css/);
    assert.deepEqual(baseline(), { 'apps/web/src/a.ts': 2, 'tools/b.sh': 1 });
  });

  it('accepts a moved file with --update when the total does not rise', () => {
    mkdirSync(path.join(work, 'apps/web/src/geom'));
    renameSync(path.join(work, 'apps/web/src/a.ts'), path.join(work, 'apps/web/src/geom/a.ts'));
    assert.equal(run().status, 1);
    assert.equal(run('--update').status, 0);
    assert.deepEqual(baseline(), { 'apps/web/src/geom/a.ts': 2, 'tools/b.sh': 1 });
  });

  it('refuses a moved file that gained a comment', () => {
    rmSync(path.join(work, 'apps/web/src/a.ts'));
    write('apps/web/src/b.ts', `${START['apps/web/src/a.ts']}// Four.\n`);
    assert.equal(run('--update').status, 1);
  });

  it('checks only the files it is given, as the commit hook does', () => {
    write('apps/web/src/a.ts', `${START['apps/web/src/a.ts']}// Four.\n`);
    assert.equal(run(path.join(work, 'tools/b.sh')).status, 0);
    assert.equal(run(path.join(work, 'apps/web/src/a.ts')).status, 1);
    assert.equal(run(path.join(work, 'README.md')).status, 0);
  });

  it('is created only once', () => {
    assert.equal(run('--create').status, 2);
  });
});

describe('update', () => {
  it('lowers, removes and never raises', () => {
    assert.deepEqual(update({ a: 2, b: 1 }, { a: 1, b: 0 }), { baseline: { a: 1 } });
    assert.deepEqual(update({ a: 2 }, { a: 3 }), { refused: 'raises', files: ['a'] });
    assert.deepEqual(update({ a: 2 }, { a: 1, c: 1 }), { baseline: { a: 1, c: 1 } });
    assert.deepEqual(update({ a: 2 }, { a: 2, c: 1 }), { refused: 'adds', files: ['c'] });
  });
});

describe('the files it covers', () => {
  it('leaves out upstream, generated and data files', () => {
    for (const file of [
      'packages/sakuga-vfx/src/core.ts',
      'packages/sakuga-vfx/test/a.test.ts',
      'apps/api/drizzle/meta/x.ts',
      'apps/web/src/catalog/__golden__/a.ts',
      'pnpm-lock.yaml',
      'apps/api/media-migrations/0001.sql',
      'docs/a.md',
    ])
      assert.equal(covered(file), false, file);
    for (const file of ['apps/web/src/a.tsx', 'charts/my-home/values.yaml', 'apps/web/Dockerfile'])
      assert.equal(covered(file), true, file);
  });
});
