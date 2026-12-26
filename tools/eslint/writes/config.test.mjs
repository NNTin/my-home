import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import { writes } from './index.mjs';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const eslint = new ESLint({ cwd: root });

const on = async (file) => {
  const config = await eslint.calculateConfigForFile(`${root}/${file}`);
  return Object.keys(writes.rules)
    .filter((rule) => config.rules?.[`writes/${rule}`]?.[0] === 2)
    .sort();
};

describe('the writes rules in the configuration', () => {
  it('are errors for the api, with the write module and the failures module as the only places', async () => {
    const api = ['no-disable', 'no-status-literals', 'only-in-write-module'];
    assert.deepEqual(await on('apps/api/src/db/placements.ts'), api);
    assert.deepEqual(await on('apps/api/src/server.ts'), api);
    assert.deepEqual(
      await on('apps/api/src/routes/photos.ts'),
      [...api, 'no-tables-in-routes'].sort(),
    );
    assert.deepEqual(await on('apps/api/src/write/index.ts'), ['no-disable', 'no-status-literals']);
    for (const schema of ['schema.ts', 'userdata-schema.ts', 'access-schema.ts']) {
      assert.deepEqual(
        await on(`apps/api/src/db/${schema}`),
        [...api, 'parsed-columns'].sort(),
        schema,
      );
    }
    assert.deepEqual(await on('apps/api/src/db/columns.ts'), api);
    assert.deepEqual(await on('apps/api/src/core/errors.ts'), [
      'no-disable',
      'only-in-write-module',
    ]);
  });

  it('are errors for the page, with the api module and the save path as the only places', async () => {
    const web = ['no-disable', 'no-failure-status', 'only-in-save-path'];
    assert.deepEqual(await on('apps/web/src/home-viewer/Viewer.tsx'), web);
    assert.deepEqual(await on('apps/web/src/placements/sync.ts'), web);
    assert.deepEqual(await on('apps/web/src/piece-page/UseEditor.tsx'), web);
    assert.deepEqual(await on('apps/web/src/save/loop.ts'), ['no-disable', 'no-failure-status']);
    assert.deepEqual(await on('apps/web/src/api/index.ts'), ['no-disable']);
    assert.deepEqual(await on('apps/web/src/placements/sync.test.ts'), ['no-disable']);
  });

  it('have no options and no list of exceptions', async () => {
    const config = await import('../../../eslint.config.js');
    const blocks = config.default.filter((block) => block.plugins?.writes);
    assert.equal(blocks.length, 7);
    for (const block of blocks) {
      for (const [rule, setting] of Object.entries(block.rules)) {
        assert.equal(setting, 'error', rule);
      }
    }
    for (const rule of Object.values(writes.rules)) assert.deepEqual(rule.meta.schema, []);
  });
});
