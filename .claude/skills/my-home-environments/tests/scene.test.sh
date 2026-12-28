#!/usr/bin/env bash
set -euo pipefail
scripts=$(cd "$(dirname "${BASH_SOURCE[0]}")/../scripts" && pwd)

SCRIPTS_DIR=$scripts node --input-type=module <<'JS'
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

const { SCENE, loadingScreenGone, waitForViewerSurface } = await import(
  pathToFileURL(path.join(process.env.SCRIPTS_DIR, 'scene.mjs')).href
);
const { TIMEOUT } = await import(pathToFileURL(path.join(process.env.SCRIPTS_DIR, 'timeouts.mjs')).href);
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

await check('the visible canvas and the loading screen share one page load deadline', async () => {
  const calls = [];
  let release;
  const firstFrame = new Promise((resolve) => { release = resolve; });
  const page = {
    waitForSelector: (selector, options) => {
      calls.push({ selector, ...options });
      return firstFrame;
    },
  };
  const ready = waitForViewerSurface(page);
  assert.deepEqual(calls, [
    { selector: SCENE, timeout: TIMEOUT.PAGE },
    { selector: '#boot', state: 'detached', timeout: TIMEOUT.PAGE },
  ]);
  release();
  await ready;
});

await check('a missing viewer surface keeps its timeout and reports startup state', async () => {
  const page = {
    waitForSelector: async (selector, options) => {
      if (selector === '#boot') return;
      assert.equal(selector, SCENE);
      assert.equal(options.timeout, 1234);
      throw new Error('test timeout');
    },
    evaluate: async (_read, selector) => {
      assert.equal(selector, SCENE);
      return { boot: 'loading', viewer: false, canvases: [] };
    },
  };
  await assert.rejects(waitForViewerSurface(page, 1234), /test timeout\nViewer on timeout:.*"boot":"loading"/);
});

await check('measuring a touch target leaves every box it scrolled where it was', async () => {
  const { missedTouches } = await import(pathToFileURL(path.join(process.env.SCRIPTS_DIR, 'scene.mjs')).href);
  const noHost = () => ({});
  const view = { scrollLeft: 0, scrollTop: 0, parentElement: null, getRootNode: noHost };
  const stage = { scrollLeft: 0, scrollTop: 7, parentElement: null, getRootNode: noHost };
  view.parentElement = stage;
  const button = {
    parentElement: view,
    getRootNode: noHost,
    getClientRects: () => [{}],
    scrollIntoView: () => {
      view.scrollLeft = 113;
      stage.scrollTop = 0;
    },
    getBoundingClientRect: () => ({ x: 300, y: 300, width: 44, height: 44 }),
    getAttribute: (name) => (name === 'aria-label' ? 'More' : null),
    contains: () => false,
    textContent: 'More',
  };
  const seen = [];
  globalThis.window = { scrollX: 0, scrollY: 0, scrollTo: () => {} };
  globalThis.document = {
    documentElement: { clientWidth: 390, clientHeight: 844 },
    elementFromPoint: () => {
      seen.push(view.scrollLeft);
      return button;
    },
  };
  try {
    assert.deepEqual(missedTouches([button], 44), []);
  } finally {
    delete globalThis.window;
    delete globalThis.document;
  }
  assert.deepEqual(seen, [113, 113, 113, 113, 113]);
  assert.deepEqual([view.scrollLeft, stage.scrollTop], [0, 7]);
});

console.log(`${passed} passed`);
JS
