import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import { security } from './index.mjs';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const eslint = new ESLint({ cwd: root });

const on = async (file) => {
  const config = await eslint.calculateConfigForFile(`${root}/${file}`);
  return Object.keys(security.rules)
    .filter((rule) => config.rules?.[`security/${rule}`]?.[0] === 2)
    .sort();
};

const ALL = Object.keys(security.rules).sort();
const without = (...rules) => ALL.filter((rule) => !rules.includes(rule));

describe('the security rules in the configuration', () => {
  it('hold every file of the api, with each rule naming its only places', async () => {
    assert.deepEqual(await on('apps/api/src/routes/photos.ts'), ALL);
    assert.deepEqual(await on('apps/api/src/app.ts'), ALL);
    assert.deepEqual(
      await on('apps/api/src/routes/public-path.ts'),
      without('no-cors-header', 'only-declared-public-paths'),
    );
    for (const file of ['apps/api/src/routes/oauth.ts', 'apps/api/src/mcp/route.ts'])
      assert.deepEqual(await on(file), without('only-declared-public-paths'), file);
    for (const file of ['apps/api/src/core/actor.ts', 'apps/api/src/core/client-ip.ts'])
      assert.deepEqual(await on(file), without('identity-headers-in-core'), file);
    assert.deepEqual(await on('apps/api/src/routes/live.ts'), without('no-hijack'));
  });

  it('hold the masks and render services to no dynamic code, no CORS and no exceptions', async () => {
    const services = ['no-cors-header', 'no-disable', 'no-dynamic-code'];
    assert.deepEqual(await on('apps/masks/src/server.ts'), services);
    assert.deepEqual(await on('apps/render/src/server.mjs'), services);
  });

  it('leave tests out', async () => {
    assert.deepEqual(await on('apps/api/test/route-access.test.ts'), []);
    assert.deepEqual(await on('apps/render/src/server.test.mjs'), []);
  });
});
