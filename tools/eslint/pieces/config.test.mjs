import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import { pieces } from './index.mjs';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const eslint = new ESLint({ cwd: root });

const on = async (file) => {
  const config = await eslint.calculateConfigForFile(`${root}/${file}`);
  return Object.keys(pieces.rules)
    .filter((rule) => config.rules?.[`pieces/${rule}`]?.[0] === 2)
    .sort();
};

describe('the pieces rules in the configuration', () => {
  it('hold every piece module, and nothing beside one', async () => {
    assert.deepEqual(await on('apps/web/src/catalog/garden/shrub/index.ts'), [
      'no-disable',
      'pure',
    ]);
    assert.deepEqual(await on('apps/web/src/catalog/window/casement/index.ts'), [
      'no-disable',
      'pure',
    ]);
    assert.deepEqual(await on('apps/web/src/catalog/parts.ts'), []);
    assert.deepEqual(await on('apps/web/src/catalog/garden/garden.test.ts'), []);
  });

  it('hold the property test and its support, but not the test of the support with its made-up pieces', async () => {
    const held = ['every-type', 'no-disable'];
    assert.deepEqual(await on('apps/web/src/catalog/properties.test.ts'), held);
    assert.deepEqual(await on('apps/web/src/test/pieces/cases.ts'), held);
    assert.deepEqual(await on('apps/web/src/test/pieces/pieces.test.ts'), ['no-disable']);
    assert.deepEqual(await on('apps/web/src/catalog/golden.test.ts'), []);
  });

  it('have no options and no list of exceptions', async () => {
    const config = await import('../../../eslint.config.js');
    const blocks = config.default.filter((block) => block.plugins?.pieces);
    assert.equal(blocks.length, 3);
    for (const block of blocks)
      for (const [rule, setting] of Object.entries(block.rules))
        assert.equal(setting, 'error', rule);
    for (const rule of Object.values(pieces.rules)) assert.deepEqual(rule.meta.schema, []);
  });
});
