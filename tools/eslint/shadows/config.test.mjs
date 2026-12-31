import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const eslint = new ESLint({ cwd: root });

const on = async (file) => {
  const config = await eslint.calculateConfigForFile(`${root}/${file}`);
  return config.rules?.['shadows/no-model-caster']?.[0] === 2;
};

describe('the shadows rule in the configuration', () => {
  it('is an error for the page, with the proxy helper and the pet preview as the only places', async () => {
    assert.equal(await on('apps/web/src/models/load.ts'), true);
    assert.equal(await on('apps/web/src/models/piece-load.ts'), true);
    assert.equal(await on('apps/web/src/scene/FurnitureLayer.tsx'), true);
    assert.equal(await on('apps/web/src/mcp-app/shots.ts'), true);
    assert.equal(await on('apps/web/src/scene/shadowProxies.ts'), false);
    assert.equal(await on('apps/web/src/piece-page/PetPreview.tsx'), false);
  });
});
