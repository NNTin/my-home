// The front effects layer lies over what is alive, not over the page (AGENTS.md § Changes made here, C8, #830):
// each effect says where it draws, and the canvas is placed and sized to that. An effect that drew outside what
// it said would be cut off, so every effect is run here on a page without a browser (fake-page.mjs) and each
// drawing is compared with the box the layer was given.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { fakePage } from './fake-page.mjs';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const CORE = readFileSync(path.join(root, 'core.js'), 'utf8');
const PROGRESS = readFileSync(path.join(root, 'progress/progress.js'), 'utf8');

const FRAME = 1 / 60;

/** What the front layer was asked to draw in its last frame, in viewport CSS pixels, cut to the viewport. */
function drawn(page) {
  const { front } = page.window.SakugaFX;
  const box = page.front()?.context?.drawn;
  if (!box || !front.w) return null;
  const { innerWidth, innerHeight } = page.window;
  const cut = [
    Math.max(0, box[0] / front.scale + front.x),
    Math.max(0, box[1] / front.scale + front.y),
    Math.min(innerWidth, box[2] / front.scale + front.x),
    Math.min(innerHeight, box[3] / front.scale + front.y),
  ];
  return cut[2] > cut[0] && cut[3] > cut[1] ? cut : null;
}

/** One frame; fails when a drawing left the box the layer was given, or the box left the canvas. */
function step(page, dt, what) {
  const fx = page.window.SakugaFX;
  const context = page.front()?.context;
  if (context) context.drawn = null;
  fx.advance(dt);
  const box = drawn(page);
  const { front } = fx;
  if (!box) return front;
  const [l, t, r, b] = front.need;
  const slack = 0.01;
  assert.ok(
    box[0] >= l - slack && box[1] >= t - slack && box[2] <= r + slack && box[3] <= b + slack,
    `${what}: drew ${box.map((v) => v.toFixed(1))} outside its box ${front.need}`,
  );
  assert.ok(
    l >= front.x && t >= front.y && r <= front.x + front.w && b <= front.y + front.h,
    `${what}: its box ${front.need} is outside the canvas at ${[front.x, front.y, front.w, front.h]}`,
  );
  const canvas = page.front();
  assert.equal(canvas.width, Math.round(front.w * front.scale), `${what}: the canvas's width`);
  assert.equal(
    canvas.style.cssText,
    `left:${front.x}px;top:${front.y}px;width:${front.w}px;height:${front.h}px`,
  );
  return front;
}

/** Every effect of the core, with options that stretch it. */
const EFFECTS = {
  puff: [
    {},
    { n: 9, size: 30, vx: 120, vy: -90, life: 1.4, spread: 2 },
    { size: 3, vx: -90, vy: 4 },
  ],
  burst: [{}, { r: 98, spikes: 17, life: 0.48 }],
  shards: [{}, { n: 11, speed: 270, size: 9, life: 0.95, arc: 6.28, grav: 300 }],
  ring: [{}, { rx: 90, ry: 60, life: 0.8, w: 12 }],
  splash: [{}, { w: 80, h: 70, life: 1.1 }],
  slash: [{}, { len: 200, ang: 1.9, thick: 30, turn: -1 }],
  lines: [{}, { n: 12, dir: 0.7, len: 160, spread: 50, life: 0.5 }],
  ticks: [{}, { n: 9, r: 20, len: 26, dir: -1.57, fan: 0.698, life: 0.55 }],
  donut: [{}, { r: 44, vx: -80, vy: 60, life: 1.6, tilt: 0.9 }],
  wob: [{}, { dir: -1, r: 40, life: 0.7 }],
  kira: [{}, { r: 30, life: 0.9 }],
};
const WORDS = ['don', 'kachi', 'shu', 'pon', 'zuza', 'gogo'];

function run(page, name, fire) {
  let frames = 0;
  fire(page.window.SakugaFX);
  // uneven frames too: a slow frame is 34 ms at most (the clock's cap)
  for (let i = 0; i < 400 && (i === 0 || page.window.SakugaFX.front.w); i++) {
    const front = step(page, i % 7 === 3 ? 0.034 : FRAME, name);
    if (front.w) frames++;
  }
  return frames;
}

test('no effect of the core draws outside the box it gives the front layer', () => {
  for (const [name, variants] of Object.entries(EFFECTS)) {
    for (const [index, options] of variants.entries()) {
      for (let seed = 1; seed <= 12; seed++) {
        const page = fakePage({ width: 1200, height: 900, dpr: 2, seed });
        page.run(CORE);
        const frames = run(page, `${name} ${index} (seed ${seed})`, (fx) =>
          fx[name](600, 450, { ...options }),
        );
        assert.ok(frames > 5, `${name} was drawn for ${frames} frames`);
        assert.equal(page.front().width, 0, `${name}: the layer has no pixels once it is over`);
      }
    }
  }
});

test('no word draws outside its box', () => {
  for (const word of WORDS) {
    for (const options of [
      {},
      { size: 170, rot: -0.12, life: 1.05 },
      { size: 150, rot: 0.4, life: 2.9 },
    ]) {
      const page = fakePage({ width: 1200, height: 900, dpr: 2 });
      page.run(CORE);
      const frames = run(page, word, (fx) => fx.sfx(word, 600, 450, { ...options }));
      assert.ok(frames > 5, `${word} was drawn for ${frames} frames`);
    }
  }
});

test('the box follows a scroll, and is cut at the edge of the viewport', () => {
  const page = fakePage({ width: 390, height: 844, dpr: 2 });
  page.run(CORE);
  const fx = page.window.SakugaFX;
  fx.ring(380, 1200, { rx: 40, ry: 12, life: 5 });
  step(page, FRAME, 'below the fold');
  assert.equal(fx.front.w, 0, 'nothing of it is in the viewport: no pixels');
  page.scrollY = 800;
  const front = step(page, FRAME, 'scrolled to');
  assert.ok(
    front.w > 0 && front.x + front.w === 390,
    `cut at the right edge: ${front.x} + ${front.w}`,
  );
  assert.ok(front.y < 400 && front.y + front.h > 400, `around y 400 of the viewport: ${front.y}`);
});

test('an effect without a box gets the whole viewport', () => {
  const page = fakePage({ width: 390, height: 844, dpr: 2 });
  page.run(CORE);
  const fx = page.window.SakugaFX;
  const handle = fx.persist(() => {});
  const front = step(page, FRAME, 'a persistent drawing without a box');
  assert.deepEqual([front.x, front.y, front.w, front.h], [0, 0, 390, 844]);
  handle.dead = true;
  step(page, FRAME, 'over');
  assert.equal(page.front().width, 0);
});

test('a small effect is drawn at the full pixel ratio, a large one with fewer pixels', () => {
  const page = fakePage({ width: 390, height: 844, dpr: 2 });
  page.run(CORE);
  const fx = page.window.SakugaFX;
  fx.kira(200, 400, { r: 9, life: 5 });
  assert.equal(step(page, FRAME, 'a glint').scale, 2);
  fx.ring(200, 400, { rx: 100, ry: 100, life: 5 });
  const front = step(page, FRAME, 'a large ring');
  assert.ok(front.scale < 2 && front.scale >= 1, `scale ${front.scale}`);
  const canvas = page.front();
  assert.ok(
    canvas.width * canvas.height <= (390 * 844 * 4) / 10,
    'at most a tenth of the viewport',
  );
});

const PHONE = { width: 390, height: 844, dpr: 2, left: 55, wide: 280 };
/** A bar as wide as a desktop page: its ground and pebbles lie far from its cloud. */
const WIDE = { width: 1440, height: 900, dpr: 1, left: 200, wide: 1000 };

/** The loading bar, loading as the viewer's start does: in steps, to the end. */
function load(seed, { width, height, dpr, left, wide } = PHONE) {
  const host = { left, top: 330, width: wide, height: 210 };
  const page = fakePage({
    width,
    height,
    dpr,
    seed,
    rects: { ':host': host, '.prog': host, '.bar': { left, top: 400, width: wide, height: 38 } },
  });
  page.run(PROGRESS);
  const fx = page.window.SakugaFX;
  const el = new (page.defined.get('sakuga-progress'))();
  el.connectedCallback();
  const goals = [
    [0, 0.25],
    [0.4, 0.3],
    [0.9, 0.45],
    [1.5, 0.5],
    [2.4, 0.65],
    [3.6, 0.99],
    [5, 1],
  ];
  // the app holds the finished bar for 1.1 s, lets its card leave in 0.18 s and removes it
  const HOLD = 1.28;
  let paints = 0;
  let largest = 0;
  let doneAt = Infinity;
  for (let i = 0; i * FRAME < doneAt + HOLD; i++) {
    const now = i * FRAME;
    for (const [at, goal] of goals) if (Math.abs(now - at) < FRAME / 2) el.set(goal);
    const before = fx.stats.paints;
    step(page, FRAME, `the loading bar at ${now.toFixed(2)} s`);
    if (el.done && doneAt === Infinity) doneAt = now;
    if (fx.stats.paints === before) continue;
    paints++;
    if (!el.done) largest = Math.max(largest, page.front().width * page.front().height);
  }
  el.disconnectedCallback();
  step(page, FRAME, 'the bar removed');
  return { fx, el, page, paints, largest };
}

test('the loading bar draws inside its box, from the first step to after the end', () => {
  for (let seed = 1; seed <= 8; seed++) {
    const { el, paints, page } = load(seed, seed % 2 ? PHONE : WIDE);
    assert.ok(el.done, 'the load ended');
    assert.ok(paints > 300, `painted ${paints} frames`);
    assert.equal(page.front().width, 0, 'no pixels once the bar is removed');
  }
});

test('a load on a phone repaints a tenth of the pixels a layer over the viewport would', () => {
  const { fx, paints, largest } = load(1);
  const viewport = 390 * 2 * 844 * 2;
  const { pixels } = fx.stats;
  assert.equal(fx.stats.paints, paints);
  assert.ok(
    pixels * 10 <= viewport * paints,
    `${pixels} pixels in ${paints} paints: ${((pixels / paints / viewport) * 100).toFixed(1)}% of the viewport each`,
  );
  assert.ok(
    largest * 10 <= viewport,
    `the largest paint before the end is ${largest} of ${viewport} pixels`,
  );
});
