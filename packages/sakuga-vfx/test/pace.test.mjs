// The page can pace the effects (AGENTS.md § Changes made here, C9): with `SakugaFX.pace` set, the clock still
// steps every component on every frame, and draws the layers only that often. Run on a page without a browser
// (fake-page.mjs), with the animation frames and the wall's time driven by the test.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { fakePage } from './fake-page.mjs';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const CORE = readFileSync(path.join(root, 'core.js'), 'utf8');
const HZ = 60;

/** A page whose frames the test runs: `frames(n)` runs n frames at 60 Hz and says how many were asked for. */
function paced(pace) {
  const page = fakePage({ width: 390, height: 844, dpr: 2 });
  let wall = 0;
  let asked = [];
  page.window.requestAnimationFrame = (run) => asked.push(run);
  page.window.performance.now = () => wall;
  page.run(CORE);
  const fx = page.window.SakugaFX;
  fx.pace = pace;
  page.frames = (count) => {
    let ran = 0;
    for (let n = 0; n < count && asked.length; n++) {
      wall += 1000 / HZ;
      const due = asked;
      asked = [];
      for (const run of due) run(wall);
      ran++;
    }
    return ran;
  };
  return { page, fx };
}

test('without a pace every frame draws the front layer', () => {
  const { page, fx } = paced(0);
  fx.puff(100, 100, { life: 1 });
  page.frames(30);
  assert.equal(fx.stats.paints, 30);
  assert.equal(fx.stats.held, 0);
  assert.equal(fx.stats.unpaced, 30);
});

test('paced on twos, a second of effects is drawn 12 times and stepped 60 times', () => {
  const { page, fx } = paced(1 / 12);
  fx.puff(100, 100, { life: 5 });
  page.frames(HZ);
  assert.equal(fx.stats.frames, HZ);
  assert.equal(fx.stats.paints, 12);
  assert.equal(fx.stats.held, HZ - 12);
  assert.equal(fx.stats.unpaced, 0);
});

test('a paced effect lives as long as an unpaced one', () => {
  const lifeInFrames = (pace) => {
    const { page, fx } = paced(pace);
    fx.puff(100, 100, { life: 0.5 });
    return page.frames(600);
  };
  const plain = lifeInFrames(0);
  const slow = lifeInFrames(1 / 12);
  assert.ok(plain >= 30 && plain <= 33, `unpaced: ${plain} frames`);
  assert.ok(slow >= plain && slow <= plain + 5, `paced: ${slow} frames, unpaced ${plain}`);
});

test('what was held back is drawn before the clock sleeps', () => {
  const { page, fx } = paced(1 / 12);
  let last = -1;
  const owner = { awake: true };
  fx.persist((_k, age) => (last = age), undefined, owner, [0, 0, 50, 50]);
  page.frames(3);
  const drawnWhileAwake = last;
  owner.awake = false;
  page.frames(5);
  assert.equal(fx.stats.running, false);
  assert.ok(last > drawnWhileAwake, 'the last frames were drawn when it went to sleep');
  assert.ok(Math.abs(last - 4 / HZ) < 1e-6, `drawn at the age ${last}, stepped to ${4 / HZ}`);
});

test('the pace is a number of seconds, never negative', () => {
  const { fx } = paced(0);
  fx.pace = -1;
  assert.equal(fx.pace, 0);
  fx.pace = 'x';
  assert.equal(fx.pace, 0);
  fx.pace = 0.05;
  assert.equal(fx.pace, 0.05);
});

test('a page can be paced from its first frame by an attribute of <html>', () => {
  const page = fakePage({ width: 390, height: 844, dpr: 2 });
  page.window.document.documentElement = { dataset: { skPace: '0.0833' } };
  page.run(CORE);
  assert.equal(page.window.SakugaFX.pace, 0.0833);
});
