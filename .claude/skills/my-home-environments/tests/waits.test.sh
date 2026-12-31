#!/usr/bin/env bash
set -euo pipefail
scripts=$(cd "$(dirname "${BASH_SOURCE[0]}")/../scripts" && pwd)

SCRIPTS_DIR=$scripts node --input-type=module <<'JS'
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const load = (name) => import(pathToFileURL(path.join(process.env.SCRIPTS_DIR, name)).href);
const waits = await load('waits.mjs');
const { BASE_TIMEOUTS, SLOW_VARIABLE, TIMEOUT, slowFactor, timeouts } = await load('timeouts.mjs');

let passed = 0;
const check = async (name, run) => {
  await run();
  passed += 1;
  console.log(`ok    ${name}`);
};

let frame = { attributes: {}, hud: undefined };
globalThis.window = { innerWidth: 400, innerHeight: 300 };
let frames = 0;
globalThis.requestAnimationFrame = (step) => {
  frames += 1;
  queueMicrotask(step);
};
const box = (top) => ({ width: 10, height: 10, top, left: 0, bottom: top + 10, right: 10 });
const element = (top, rest = {}) => ({ getBoundingClientRect: () => box(top), ...rest });
globalThis.document = {
  get images() {
    return frame.images ?? [];
  },
  querySelectorAll: (selector) =>
    selector === '.catalog-thumb:not(.finish-swatch), .type-thumb' ? (frame.thumbs ?? []) : [],
  get documentElement() {
    return {
      get attributes() {
        return Object.entries(frame.attributes).map(([name, value]) => ({ name, value }));
      },
      getAttribute: (name) => frame.attributes[name] ?? null,
    };
  },
  querySelector: (selector) =>
    selector === waits.WALK_HUD && frame.hud ? { dataset: frame.hud } : null,
};

const run = (code, arg) => (typeof code === 'string' ? (0, eval)(code) : code(arg));

function fakePage(frames) {
  let at = 0;
  const page = {
    asked: [],
    keys: [],
    keyboard: {
      down: async (key) => page.keys.push(`down ${key}`),
      up: async (key) => page.keys.push(`up ${key}`),
    },
    async waitForFunction(code, arg, options) {
      page.asked.push(options.timeout);
      for (; at < frames.length; at++) {
        frame = frames[at];
        if (run(code, arg)) return true;
      }
      throw new Error(`page.waitForFunction: Timeout ${options.timeout}ms exceeded.`);
    },
    evaluate: async (code, arg) => run(code, arg),
  };
  frame = frames[0];
  return page;
}

const states = (attributes) => ({ attributes, hud: undefined });

await check('the timeouts are named, and one factor makes every one longer', () => {
  assert.deepEqual(timeouts({}), BASE_TIMEOUTS);
  assert.equal(TIMEOUT.SETTLE, BASE_TIMEOUTS.SETTLE * slowFactor());
  const slow = timeouts({ [SLOW_VARIABLE]: '2.5' });
  for (const [name, ms] of Object.entries(BASE_TIMEOUTS)) assert.equal(slow[name], ms * 2.5);
  assert.throws(() => timeouts({ [SLOW_VARIABLE]: '0.5' }), /MY_HOME_SLOW is a factor of 1 or more/);
  assert.throws(() => timeouts({ [SLOW_VARIABLE]: 'fast' }), /not "fast"/);
  assert.throws(() => {
    TIMEOUT.SETTLE = 1;
  }, TypeError);
});

await check('settled resolves once the app says the view settled, in the tier asked for', async () => {
  const page = fakePage([
    states({ 'data-app-view': 'moving', 'data-app-tier': 'fast' }),
    states({ 'data-app-view': 'settled', 'data-app-tier': 'fast' }),
    states({ 'data-app-view': 'settled', 'data-app-tier': 'beautiful' }),
  ]);
  const before = frames;
  await waits.settled(page, { tier: 'beautiful' });
  assert.deepEqual(page.asked, [TIMEOUT.SETTLE, TIMEOUT.SETTLE]);
  assert.equal(frames - before, 2, 'the page has two frames to react to what was done before');
});

await check('a state that does not come fails with what was waited for and what it was', async () => {
  const page = fakePage([states({ 'data-app-view': 'moving', 'data-app-boot': 'gone' })]);
  await assert.rejects(waits.settled(page, { timeout: 5 }), (error) => {
    assert.equal(
      error.message,
      'waited 5 ms for the 3D view to settle; it was {"view":"moving","boot":"gone"}; ' +
        'the page gives no frame readout',
    );
    assert.match(error.cause.message, /Timeout 5ms exceeded/);
    return true;
  });
});

await check('a view that does not settle names who kept asking for frames while it waited', async () => {
  const page = fakePage([states({ 'data-app-view': 'moving' })]);
  let at = 1000;
  globalThis.__myHomeFrameReadout = () => {
    at += 5000;
    return {
      at,
      drawn: at / 10,
      asks: { 'live-layer': { count: at / 20, last: at } },
      camera: { moves: 0, last: null, at: [0, 0, 0] },
      loop: { owed: 2, held: 'frame', state: 'settling', frameloop: 'demand' },
    };
  };
  try {
    await assert.rejects(waits.settled(page, { timeout: 5 }), (error) => {
      assert.match(
        error.message,
        /^waited 5 ms for the 3D view to settle; it was \{"view":"moving"\}; frames in the 5\.0 s waited: 500 drawn for 250 named requests; asked by live-layer ×250 \(last 0\.0 s before the end\); camera moved in 0 frames, last never/,
      );
      assert.match(error.cause.message, /Timeout 5ms exceeded/);
      return true;
    });
  } finally {
    delete globalThis.__myHomeFrameReadout;
  }
});

await check('saved, the sheet at its snap and a loaded chunk wait for their states', async () => {
  await waits.saved(fakePage([states({ 'data-app-save': 'saving' }), states({ 'data-app-save': 'saved' })]));
  await waits.sheetAt(
    fakePage([states({ 'data-app-sheet': 'moving' }), states({ 'data-app-sheet': 'half' })]),
    'half',
  );
  await waits.chunkLoaded(
    fakePage([states({ 'data-app-chunks': 'render-views' }), states({ 'data-app-chunks': 'catalog-page render-views' })]),
    'catalog-page',
  );
  await assert.rejects(
    waits.saved(fakePage([states({ 'data-app-save': 'offline' })]), { timeout: 7 }),
    /waited 7 ms for the placements to be saved; it was \{"save":"offline"\}/,
  );
  await assert.rejects(
    waits.chunkLoaded(fakePage([states({ 'data-app-chunks': 'catalog-page-x' })]), 'catalog-page', { timeout: 1 }),
    /the lazy chunk catalog-page to load/,
  );
});

await check('a closed map is also no map at all; an open one is only open', async () => {
  await waits.mapIs(fakePage([states({})]), 'closed');
  await waits.mapIs(fakePage([states({ 'data-app-map': 'closed' })]), 'closed');
  await assert.rejects(waits.mapIs(fakePage([states({})]), 'open', { timeout: 1 }), /the map to be open/);
});

const hud = (still, figure) => ({
  attributes: { 'data-app-figure': still ? 'still' : 'moving' },
  hud: { x: '0.00', y: '0.00', z: '0.00', yaw: '0.000', pitch: '0.000', level: 'souterrain', ...figure },
});

await check('figureAt waits for the figure to stand still where it is asked, not just to be there', async () => {
  const page = fakePage([
    hud(false, { x: '1.00' }),
    hud(false, { x: '2.00' }),
    hud(true, { x: '1.00' }),
    hud(true, { x: '2.00' }),
  ]);
  await waits.figureAt(page, 'at x 2', (f, x) => Math.abs(f.x - x) < 0.01, 2);
  assert.equal(frame.hud.x, '2.00');
  assert.equal(frame.attributes['data-app-figure'], 'still');
});

await check('figureCondition is a fresh look at the figure each time, with its state kept in the page', async () => {
  const page = fakePage([
    hud(true, { x: '0.00' }),
    hud(false, { x: '0.10' }),
    hud(false, { x: '0.20' }),
    hud(true, { x: '0.20' }),
  ]);
  const stopped = waits.figureCondition((f, from, state) => {
    if (!f.still) state.moved = true;
    return Boolean(state.moved) && f.still && f.x > from;
  }, 0.1);
  await waits.until(page, 'the figure to walk and stop', stopped);
  assert.equal(frame.hud.x, '0.20');
  assert.equal(frame.attributes['data-app-figure'], 'still');
});

await check('a string that names a function is no condition: it would be taken as true at once', () => {
  const condition = waits.figureCondition(() => false);
  frame = hud(true, {});
  assert.equal(typeof (0, eval)(condition), 'boolean');
});

await check('a figure that never arrives fails with where it stood', async () => {
  const page = fakePage([hud(true, { x: '1.00', level: 'garden' })]);
  await assert.rejects(
    waits.figureAt(page, 'on the souterrain', (f, level) => f.level === level, 'souterrain', { timeout: 3 }),
    (error) => {
      assert.match(error.message, /^waited 3 ms for the walk figure to stand still on the souterrain; it was /);
      assert.match(error.message, /"x":1,.*"level":"garden","still":true/);
      return true;
    },
  );
  await assert.rejects(waits.figureStill(fakePage([states({})]), { timeout: 1 }), /it was undefined|it was null/);
});

await check('holding presses a key until the state comes, and lets go when it does not', async () => {
  const page = fakePage([hud(false, { x: '0.00' }), hud(false, { x: '0.50' })]);
  await waits.holding(page, 'w', 'the figure walking', () => Number(document.querySelector(waits.WALK_HUD).dataset.x) > 0.4);
  assert.deepEqual(page.keys, ['down w', 'up w']);
  const stuck = fakePage([hud(false, {})]);
  await assert.rejects(
    waits.holding(stuck, 'a', 'the figure walking', () => false, null, { timeout: 2 }),
    /waited 2 ms for the figure walking while a is held/,
  );
  assert.deepEqual(stuck.keys, ['down a', 'up a']);
});

await check('holding presses and lets go the way it is told, for a pad', async () => {
  const page = fakePage([hud(false, {})]);
  const done = [];
  await assert.rejects(
    waits.holding(page, 'pad', 'the figure walking', () => false, null, {
      timeout: 1,
      press: async () => done.push('down'),
      release: async () => done.push('up'),
    }),
    /while pad is held/,
  );
  assert.deepEqual(done, ['down', 'up']);
  assert.deepEqual(page.keys, []);
});

const image = (top, loaded, src = 'a.png') =>
  element(top, { complete: loaded, naturalWidth: loaded ? 256 : 0, src, currentSrc: src });
const thumb = (top, drawn) => element(top, { querySelector: () => (drawn ? {} : null) });

await check('imagesShown waits for the images and thumbnails in view, not those below it', async () => {
  const page = fakePage([
    { attributes: {}, images: [image(10, false)], thumbs: [thumb(20, false)] },
    { attributes: {}, images: [image(10, true)], thumbs: [thumb(20, false), thumb(900, false)] },
    { attributes: {}, images: [image(10, true), image(900, false)], thumbs: [thumb(20, true), thumb(900, false)] },
  ]);
  await waits.imagesShown(page);
  assert.equal(frame.thumbs[0].querySelector() !== null, true);
  await assert.rejects(
    waits.imagesShown(fakePage([{ attributes: {}, images: [image(10, false, 'late.webp')], thumbs: [thumb(5, false)] }]), { timeout: 4 }),
    /every image in view to load .* it was \{"loading":\["late.webp"\],"thumbnails":1\}/,
  );
});

await check('drawnDuring and watchDuring count what changed over a window of the page clock', async () => {
  let now = 0;
  globalThis.window = { __draws: 0 };
  Object.defineProperty(globalThis, 'performance', { value: { now: () => now }, configurable: true });
  globalThis.requestAnimationFrame = (step) => {
    now += 16;
    if (now <= 160) globalThis.window.__draws += 1;
    queueMicrotask(step);
  };
  const page = fakePage([states({})]);
  assert.equal(await waits.drawnDuring(page, 160, () => window.__draws), 10);
  assert.equal(await waits.drawnDuring(page, 500, () => window.__draws), 0);
  globalThis.window.heading = 90;
  globalThis.requestAnimationFrame = (step) => {
    now += 16;
    if (now % 160 === 0) globalThis.window.heading += 1;
    queueMicrotask(step);
  };
  const watched = await waits.watchDuring(page, 320, () => ({ heading: window.heading }));
  assert.equal(watched.changes, 2);
  assert.deepEqual([watched.first.heading, watched.last.heading], [90, 92]);
  const quiet = await waits.watchDuring(page, 100, () => 'still');
  assert.equal(quiet.changes, 0);
});

console.log(`${passed} passed`);
JS
