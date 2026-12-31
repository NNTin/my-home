import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import { shaders } from './index.mjs';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const eslint = new ESLint({ cwd: root });

const on = async (file) => {
  const config = await eslint.calculateConfigForFile(`${root}/${file}`);
  return Object.keys(shaders.rules)
    .filter((rule) => config.rules?.[`shaders/${rule}`]?.[0] === 2)
    .sort();
};

describe('the shaders rules in the configuration', () => {
  it('hold every source file of the web app, registered or not', async () => {
    const held = ['no-disable', 'registered'];
    assert.deepEqual(await on('apps/web/src/scene/Frame.tsx'), held);
    assert.deepEqual(await on('apps/web/src/scene/fxaa.ts'), held);
    assert.deepEqual(await on('apps/web/src/beautiful/render-beautiful.ts'), held);
  });

  it('leave out the tests and their support, which build shaders to test them', async () => {
    assert.deepEqual(await on('apps/web/src/scene/output.warm-up.test.ts'), []);
    assert.deepEqual(await on('apps/web/src/test/glslang.ts'), []);
  });

  it('have no options and no list of exceptions', async () => {
    const config = await import('../../../eslint.config.js');
    const blocks = config.default.filter((block) => block.plugins?.shaders);
    assert.equal(blocks.length, 1);
    for (const block of blocks)
      for (const [rule, setting] of Object.entries(block.rules))
        assert.equal(setting, 'error', rule);
    for (const rule of Object.values(shaders.rules)) assert.deepEqual(rule.meta.schema, []);
  });
});
