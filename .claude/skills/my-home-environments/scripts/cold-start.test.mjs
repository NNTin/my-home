import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { COLD_START, coldStartCounts } from './cold-start.mjs';

const at = (path) => `https://home.test${path}`;
const resource = (path, startTime, responseEnd = startTime + 50) => ({
  name: at(path),
  startTime,
  responseEnd,
});
const MAIN = at('/assets/main-1.js');
const CHUNKS = [at('/assets/live-layer-2.js'), at('/assets/model-layer-3.js')];

const page = (resources, more = {}) => ({
  main: MAIN,
  chunks: CHUNKS,
  bootGoneAt: 5000,
  resources: [resource('/assets/main-1.js', 20, 540), ...resources],
  ...more,
});

const good = [
  resource('/api/homes', 5),
  resource('/api/homes/home', 6),
  resource('/assets/live-layer-2.js', 7),
  resource('/assets/model-layer-3.js', 8),
  resource('/api/homes/home/placements', 900),
  resource('/assets/panels-4.js', 950),
  resource('/assets/sakuga-toggle-rest-5.webp', 1000),
  resource('/assets/chili-6.glb', 5010),
  resource('/assets/pepper-coat-7.webp', 5011),
  resource('/assets/sakuga-toggle-frames-8.webp', 5200),
];

test('a cold start that asks early and holds back counts 2, 0 and 0', () => {
  assert.deepEqual(coldStartCounts(page(good)), {
    [COLD_START.early]: 2,
    [COLD_START.late]: 0,
    [COLD_START.held]: 0,
  });
});

test('data asked for only once the main chunk ran is not counted as early', () => {
  const late = good.map((entry) =>
    entry.name.endsWith('/api/homes/home') ? { ...entry, startTime: 1300 } : entry,
  );
  assert.equal(coldStartCounts(page(late))[COLD_START.early], 1);
});

test('a chunk of the first view asked for late, or never, is counted', () => {
  const late = good.map((entry) =>
    entry.name === CHUNKS[0] ? { ...entry, startTime: 1900 } : entry,
  );
  assert.equal(coldStartCounts(page(late))[COLD_START.late], 1);
  const never = good.filter((entry) => !CHUNKS.includes(entry.name));
  assert.equal(coldStartCounts(page(never))[COLD_START.late], 2);
});

test('a model, a coat or the frames asked for under the loading screen is counted', () => {
  const under = good.map((entry) =>
    /glb|coat|toggle-frames/.test(entry.name) ? { ...entry, startTime: 3000 } : entry,
  );
  assert.equal(coldStartCounts(page(under))[COLD_START.held], 3);
});

test('a page that cannot be measured is an error, never a zero', () => {
  assert.throws(() => coldStartCounts(page(good, { main: undefined })), /main chunk/);
  assert.throws(() => coldStartCounts({ ...page(good), resources: good }), /main chunk/);
  assert.throws(() => coldStartCounts(page(good, { chunks: null })), /chunks of the first view/);
  assert.throws(() => coldStartCounts(page(good, { bootGoneAt: undefined })), /loading screen/);
});

test('every count has its budget on both devices', () => {
  const budgets = JSON.parse(readFileSync(new URL('perf-budgets.json', import.meta.url), 'utf8'));
  for (const device of ['phone', 'desktop'])
    assert.deepEqual(
      Object.values(COLD_START).map((name) => budgets[device][name]),
      [2, 0, 0],
      device,
    );
});
