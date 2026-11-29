import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import { STALE_ASYNC_RULES } from './index.mjs';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const eslint = new ESLint({ cwd: root });
const TYPE_AWARE = [
  '@typescript-eslint/no-floating-promises',
  '@typescript-eslint/no-misused-promises',
];

const typed = new ESLint({ cwd: root, overrideConfigFile: `${root}/eslint.types.config.js` });

const levels = async (file, rules, from = eslint) => {
  const config = await from.calculateConfigForFile(`${root}/${file}`);
  return rules.map((rule) => config.rules?.[rule]?.[0] ?? 0);
};

describe('the stale-async rules in the configuration', () => {
  it('hold every file of the web app, its tests too', async () => {
    for (const file of [
      'apps/web/src/Viewer.tsx',
      'apps/web/src/render-mode/still.ts',
      'apps/web/src/walk/WalkHud.test.tsx',
      'apps/web/src/scope/useRuns.ts',
      'apps/web/src/scope/scope.test.ts',
    ]) {
      const found = [
        ...(await levels(file, STALE_ASYNC_RULES)),
        ...(await levels(file, TYPE_AWARE, typed)),
      ];
      assert.ok(
        found.every((level) => level !== 0),
        `${file}: ${found.join(' ')}`,
      );
    }
  });

  it('leave out the module itself, and nothing else of the web app', async () => {
    assert.deepEqual(
      await levels('apps/web/src/scope/scope.ts', STALE_ASYNC_RULES),
      STALE_ASYNC_RULES.map(() => 0),
    );
    const config = await import('../../../eslint.config.js');
    const blocks = config.default.filter((block) => block.plugins?.['stale-async']);
    assert.equal(blocks.length, 1);
    assert.deepEqual(blocks[0].files, ['apps/web/src/**/*.{ts,tsx}']);
    assert.deepEqual(blocks[0].ignores, ['apps/web/src/scope/scope.ts']);
  });

  it('keep type information out of the configuration the commit hook and the editors read', async () => {
    assert.deepEqual(await levels('apps/web/src/Viewer.tsx', TYPE_AWARE), [0, 0]);
    const config = await eslint.calculateConfigForFile(`${root}/apps/web/src/Viewer.tsx`);
    assert.equal(config.languageOptions.parserOptions?.projectService, undefined);
    const { scripts } = JSON.parse(readFileSync(`${root}/package.json`, 'utf8'));
    assert.match(scripts.lint, /eslint -c eslint\.types\.config\.js apps\/web\/src/);
  });

  it('are not for the api or the tools', async () => {
    for (const file of ['apps/api/src/app.ts', 'tools/check-bundle.mjs'])
      assert.deepEqual(
        await levels(file, STALE_ASYNC_RULES),
        STALE_ASYNC_RULES.map(() => 0),
        file,
      );
  });
});
