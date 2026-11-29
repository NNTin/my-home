import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { linting } from './testing.mjs';

const lint = linting('no-bare-canvas');

const OVERLAY_ON_A_BARE_CANVAS = `
await page.goto(\`/?home=\${encodeURIComponent(home)}&panel=photos&hints=off\`);
await page.waitForSelector('canvas', { timeout: 60_000 });
`;

const OVERLAY_ON_THE_SCENE = `
await page.goto(\`/?home=\${encodeURIComponent(home)}&panel=photos&hints=off\`, { timeout: TIMEOUT.PAGE });
await page.waitForSelector(SCENE, { timeout: TIMEOUT.PAGE });
`;

describe('waits/no-bare-canvas', () => {
  it('fails the overlay shots as they waited for any canvas', () => {
    const messages = lint(OVERLAY_ON_A_BARE_CANVAS);
    assert.equal(messages.length, 1);
    assert.match(messages[0], /^Select the scene with SCENE from scene\.mjs/);
  });

  it('passes the overlay shots waiting for the scene', () => {
    assert.deepEqual(lint(OVERLAY_ON_THE_SCENE), []);
  });

  it('fails a bare canvas at the start of a selector, and leaves a new canvas alone', () => {
    for (const code of [
      "await page.locator('canvas').screenshot();",
      'await page.waitForSelector(\'canvas[data-frame="settled"]\');',
      'document.querySelector(`canvas`);',
    ])
      assert.equal(lint(code).length, 1, code);
    for (const code of [
      'await page.waitForSelector(`${SCENE}[data-frame="settled"]`);',
      "const c = document.createElement('canvas');",
      "if (canvas === 'canvas') {}",
    ])
      assert.deepEqual(lint(code), [], code);
  });
});
