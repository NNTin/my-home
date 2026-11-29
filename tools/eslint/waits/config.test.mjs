import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import { waits } from './index.mjs';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const eslint = new ESLint({ cwd: root });
const RULES = Object.keys(waits.rules).map((rule) => `waits/${rule}`);
const level = async (file, rule) =>
  (await eslint.calculateConfigForFile(path.join(root, file))).rules?.[rule]?.[0] ?? 0;

const scripts = ['my-home-environments', 'my-home-photo-modelling'].flatMap((skill) =>
  readdirSync(path.join(root, '.claude/skills', skill, 'scripts'))
    .filter((name) => name.endsWith('.mjs'))
    .map((name) => `.claude/skills/${skill}/scripts/${name}`),
);

describe('the waits rules in the configuration', () => {
  it('are errors for every browser script of both skills', async () => {
    const forTests = ['waits/no-real-timer', 'waits/no-skipped-test'];
    for (const file of scripts)
      for (const rule of RULES.filter(
        (r) => r !== 'waits/no-timeout-literal' && !forTests.includes(r),
      ))
        assert.equal(await level(file, rule), 2, `${file}: ${rule}`);
  });

  it('hold every test of the apps and the shared package, and the vitest configurations', async () => {
    for (const file of [
      'apps/web/src/Mobile.test.tsx',
      'apps/web/src/test/fakeApi.ts',
      'apps/api/test/health.test.ts',
      'packages/shared/src/model/home-model.test.ts',
    ])
      for (const rule of ['waits/no-real-timer', 'waits/no-skipped-test', 'waits/no-disable'])
        assert.equal(await level(file, rule), 2, `${file}: ${rule}`);
    for (const file of ['apps/api/vitest.config.ts', 'apps/web/vite.config.ts'])
      assert.equal(await level(file, 'waits/no-skipped-test'), 2, file);
  });

  it('leave a timeout literal only to the module that names them', async () => {
    for (const file of scripts)
      assert.equal(
        await level(file, 'waits/no-timeout-literal'),
        file.endsWith('/timeouts.mjs') ? 0 : 2,
        file,
      );
  });

  it('find nothing in the scripts as they are', async () => {
    const results = await eslint.lintFiles(scripts.map((file) => path.join(root, file)));
    const found = results.flatMap((result) =>
      result.messages
        .filter((message) => message.ruleId?.startsWith('waits/'))
        .map(
          (message) => `${path.relative(root, result.filePath)}:${message.line} ${message.ruleId}`,
        ),
    );
    assert.deepEqual(found, []);
  });
});
