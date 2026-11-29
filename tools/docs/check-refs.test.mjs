import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, beforeEach, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { check, pnpmProblem } from './check-refs.mjs';

const script = fileURLToPath(new URL('./check-refs.mjs', import.meta.url));
const work = mkdtempSync(path.join(tmpdir(), 'check-refs-'));
after(() => rmSync(work, { recursive: true, force: true }));

const write = (file, text) => {
  mkdirSync(path.dirname(path.join(work, file)), { recursive: true });
  writeFileSync(path.join(work, file), text);
};
const repo = (files) => {
  for (const [file, text] of Object.entries(files)) write(file, text);
  spawnSync('git', ['add', '-A'], { cwd: work });
  return check(work);
};

const BASE = {
  'package.json': JSON.stringify({ scripts: { lint: 'eslint .', 'goldens:update': 'node x' } }),
  'apps/web/package.json': JSON.stringify({ name: '@my-home/web', scripts: { dev: 'vite' } }),
  'apps/web/src/a.ts': 'export const a = 1;\n',
  'docs/b.md': '# B\n',
  '.gitignore': 'apps/api/.data/\n',
  '.claude/skills/env/scripts/run.sh': 'echo\n',
  '.claude/skills/env/references/more.md': '# More\n',
};

beforeEach(() => {
  rmSync(work, { recursive: true, force: true });
  mkdirSync(work);
  spawnSync('git', ['init', '-q'], { cwd: work });
});

describe('the check', () => {
  it('passes paths, links, skill paths and pnpm scripts that exist', () => {
    const { problems } = repo({
      ...BASE,
      'docs/a.md': [
        '# A',
        '`apps/web/src/a.ts`, `apps/web/src/`, [b](b.md#part), [web](../apps/web/src/a.ts), [up](#a)',
        '`pnpm lint`, `pnpm goldens:update`, `pnpm --filter @my-home/web dev`, `pnpm install --frozen-lockfile`',
        '`pnpm --filter @my-home/web exec vitest run src/a.test.ts`, `apps/web/src/<family>/`, `home.json`',
        '`apps/api/.data/pglite`: made at run time, ignored by git',
        '',
      ].join('\n'),
      '.claude/skills/env/SKILL.md': '`scripts/run.sh`, [more](references/more.md)\n',
    });
    assert.deepEqual(problems, []);
  });

  it('fails a path, a link and a skill path that do not exist, with the line', () => {
    const { problems } = repo({
      ...BASE,
      'docs/a.md': '# A\n\nSee `apps/web/src/editor/geometry.ts`.\n[gone](gone.md)\n',
      '.claude/skills/env/SKILL.md': '# Env\n`scripts/old.sh`\n',
    });
    assert.deepEqual(problems.sort(), [
      '.claude/skills/env/SKILL.md:2  `scripts/old.sh` names .claude/skills/env/scripts/old.sh, which does not exist: correct the path or drop what names it',
      'docs/a.md:3  `apps/web/src/editor/geometry.ts` names apps/web/src/editor/geometry.ts, which does not exist: correct the path or drop what names it',
      'docs/a.md:4  link names docs/gone.md, which does not exist: correct the path or drop what names it',
    ]);
  });

  it('fails a pnpm script that no package has', () => {
    const { problems } = repo({
      ...BASE,
      'docs/a.md':
        '`pnpm goldens`\n`pnpm --filter @my-home/web build`\n`pnpm --filter @my-home/nope test`\n',
    });
    assert.deepEqual(problems, [
      'docs/a.md:1  `pnpm goldens`: the root package.json has no script "goldens"',
      'docs/a.md:2  `pnpm --filter @my-home/web build`: @my-home/web has no script "build"',
      'docs/a.md:3  `pnpm --filter @my-home/nope test`: no workspace package is named @my-home/nope',
    ]);
  });

  it('reads no code block, nor the design docs, which name files not built yet', () => {
    const { problems } = repo({
      ...BASE,
      'docs/a.md': '# A\n\n```sh\n`apps/web/src/nope.ts`\n```\n\n  ```js\n  `pnpm nope`\n  ```\n',
      'docs/design/plan.md': '`apps/web/src/planned.ts`\n',
    });
    assert.deepEqual(problems, []);
  });

  it('exits 1 and names each problem when run', () => {
    repo({ ...BASE, 'docs/a.md': '`apps/web/src/nope.ts`\n' });
    const result = spawnSync(process.execPath, [script], { cwd: work, encoding: 'utf8' });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /docs\/a\.md:1 .*apps\/web\/src\/nope\.ts/);
    assert.match(result.stderr, /1 references to nothing/);
  });
});

describe('pnpm commands', () => {
  const scripts = new Map([['', ['lint']]]);
  it('leaves pnpm itself and placeholders alone', () => {
    for (const words of [['install'], ['exec', 'tsx'], ['-r', 'test'], ['<script>'], []])
      assert.equal(pnpmProblem(words, scripts), undefined, words.join(' '));
  });
});
