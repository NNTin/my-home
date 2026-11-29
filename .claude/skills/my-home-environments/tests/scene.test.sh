#!/usr/bin/env bash
set -euo pipefail
scripts=$(cd "$(dirname "${BASH_SOURCE[0]}")/../scripts" && pwd)

SCRIPTS_DIR=$scripts node --input-type=module <<'JS'
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

const { SCENE, loadingScreenGone } = await import(
  pathToFileURL(path.join(process.env.SCRIPTS_DIR, 'scene.mjs')).href
);
let passed = 0;
const check = async (name, run) => {
  await run();
  passed += 1;
  console.log(`ok    ${name}`);
};

await check('the scene is a canvas, and neither of the HUD effect layers', () => {
  assert.match(SCENE, /^canvas/);
  // The core's names (packages/sakuga-vfx/core.js): the layer over the page and the one inside a control.
  assert.match(SCENE, /:not\(\.sakuga-fx\)/);
  assert.match(SCENE, /:not\(\.back\)/);
  assert.match(SCENE, /:not\(\.art\)/);
  // It still takes the attributes the scripts add to it.
  assert.equal(`${SCENE}[data-frame="settled"]`.startsWith('canvas:not('), true);
});

await check('the loading screen is waited for until it is detached, with the time given', async () => {
  const asked = [];
  const page = { waitForSelector: async (selector, options) => asked.push({ selector, ...options }) };
  await loadingScreenGone(page, 1234);
  await loadingScreenGone(page);
  assert.deepEqual(asked, [
    { selector: '#boot', state: 'detached', timeout: 1234 },
    { selector: '#boot', state: 'detached', timeout: 30_000 },
  ]);
});

await check('a screen that stays is an error the caller sees', async () => {
  const page = {
    waitForSelector: async () => {
      throw new Error('timeout');
    },
  };
  await assert.rejects(loadingScreenGone(page, 1), /timeout/);
});

const BARE = /\b(locator|waitForSelector|querySelector|querySelectorAll|\$|\$\$|\$eval|\$\$eval|click|hover|isVisible)\(\s*['"`]canvas/;
const bare = (text) =>
  text
    .split('\n')
    .map((line, index) => [index + 1, line])
    .filter(([, line]) => BARE.test(line))
    .map(([number]) => number);

await check('a bare canvas selector is found, the scene and a new canvas are not', () => {
  assert.deepEqual(bare("await page.locator('canvas').screenshot();"), [1]);
  assert.deepEqual(bare('a\nawait page.waitForSelector(\'canvas[data-frame="settled"]\');'), [2]);
  assert.deepEqual(bare('document.querySelector(`canvas`)'), [1]);
  assert.deepEqual(bare('await page.waitForSelector(`${SCENE}[data-frame="settled"]`);'), []);
  assert.deepEqual(bare("const c = document.createElement('canvas');"), []);
  assert.deepEqual(bare("if (canvas === 'canvas') {}"), []);
});

await check('no script selects a bare canvas: it uses SCENE from scene.mjs', () => {
  for (const file of readdirSync(process.env.SCRIPTS_DIR).filter((name) => name.endsWith('.mjs')))
    assert.deepEqual(
      bare(readFileSync(path.join(process.env.SCRIPTS_DIR, file), 'utf8')),
      [],
      `${file}: a bare canvas selector also matches the HUD's effect layers; use SCENE from scene.mjs`,
    );
});

console.log(`${passed} passed`);
JS
