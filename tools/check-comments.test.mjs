import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, beforeEach, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { covered } from './check-comments.mjs';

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

const CLEAN = {
  'apps/web/src/a.ts': 'export const a = 1;\n',
  'tools/b.sh': '#!/usr/bin/env bash\n# shellcheck disable=SC2016\necho "# not one"\n',
  'apps/web/src/clean.css': '.a { color: #fff; }\n',
};

beforeEach(() => {
  rmSync(work, { recursive: true, force: true });
  mkdirSync(work);
  git('init', '-q');
  for (const [file, text] of Object.entries(CLEAN)) write(file, text);
});

describe('the check', () => {
  it('passes a repository without a prose comment', () => {
    const result = run();
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /none with a prose comment/);
  });

  it('fails on one prose comment and names the file and the line', () => {
    write('apps/web/src/a.ts', 'export const a = 1;\n// One.\n');
    const result = run();
    assert.equal(result.status, 1);
    assert.match(result.stderr, /apps\/web\/src\/a\.ts:2 {2}No comments\./);
    assert.match(result.stderr, /1 comments in 3 files: no prose comment is allowed/);
  });

  it('fails on a comment in a shell script', () => {
    write('tools/b.sh', `${CLEAN['tools/b.sh']}# Three.\n`);
    const result = run();
    assert.equal(result.status, 1);
    assert.match(result.stderr, /tools\/b\.sh:4 /);
  });

  it('fails on a reference in a test title', () => {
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

  it('checks only the files it is given, as the commit hook does', () => {
    write('apps/web/src/a.ts', 'export const a = 1;\n// One.\n');
    assert.equal(run(path.join(work, 'tools/b.sh')).status, 0);
    assert.equal(run(path.join(work, 'apps/web/src/a.ts')).status, 1);
    assert.equal(run(path.join(work, 'README.md')).status, 0);
  });

  it('fails on a reference in Markdown, and reads a symlink once', () => {
    write('AGENTS.md', '# Agents\n\nThe rule (#123).\n');
    spawnSync('ln', ['-s', 'AGENTS.md', 'CLAUDE.md'], { cwd: work });
    const result = run();
    assert.equal(result.status, 1);
    assert.match(result.stderr, /AGENTS\.md:3 {2}No issue or pull request reference in Markdown/);
    assert.doesNotMatch(result.stderr, /CLAUDE\.md/);
  });

  it('takes no options', () => {
    assert.equal(run('--update').status, 2);
    assert.equal(run('--create').status, 2);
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
      'packages/sakuga-vfx/AGENTS.md',
      'apps/android/gradle/verification-metadata.xml',
      'apps/android/gradlew',
    ])
      assert.equal(covered(file), false, file);
    for (const file of [
      'apps/web/src/a.tsx',
      'charts/my-home/values.yaml',
      'apps/web/Dockerfile',
      'docs/a.md',
      'AGENTS.md',
      '.claude/skills/a/SKILL.md',
      'apps/android/app/src/main/kotlin/A.kt',
      'apps/android/app/build.gradle.kts',
      'apps/android/app/src/main/AndroidManifest.xml',
      'apps/android/gradle/libs.versions.toml',
      'apps/android/gradle.properties',
    ])
      assert.equal(covered(file), true, file);
  });
});
