import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { COLD_START, coldStartCounts, lateScripts } from './cold-start.mjs';

const at = (path) => `https://home.test${path}`;
const resource = (path, startTime, responseEnd = startTime + 50) => ({
  name: at(path),
  startTime,
  responseEnd,
});
const MAIN = at('/assets/main-1.js');

const page = (resources, more = {}) => ({
  main: MAIN,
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
  resource('/assets/sakuga-toggle-rest-5.webp', 1000),
  resource('/assets/chili-6.glb', 5010),
  resource('/assets/pepper-coat-7.webp', 5011),
  resource('/assets/sakuga-toggle-frames-8.webp', 5200),
];

test('a cold start that asks early and holds back', () => {
  assert.deepEqual(coldStartCounts(page(good)), {
    [COLD_START.early]: 2,
    [COLD_START.late]: 0,
    [COLD_START.requests]: 7,
    [COLD_START.api]: 3,
    [COLD_START.held]: 0,
  });
});

test('data asked for only once the main chunk ran is not counted as early', () => {
  const late = good.map((entry) =>
    entry.name.endsWith('/api/homes/home') ? { ...entry, startTime: 1300 } : entry,
  );
  assert.equal(coldStartCounts(page(late))[COLD_START.early], 1);
});

test('a script asked for once the main chunk had arrived is counted, and named', () => {
  const late = good.map((entry) =>
    entry.name.endsWith('live-layer-2.js') ? { ...entry, startTime: 1900 } : entry,
  );
  assert.equal(coldStartCounts(page(late))[COLD_START.late], 1);
  assert.deepEqual(lateScripts(page(late)), ['live-layer-2.js']);
});

test('a script asked for after the loading screen has gone is not part of the cold start', () => {
  const after = [...good, resource('/assets/panels-4.js', 5300)];
  assert.equal(coldStartCounts(page(after))[COLD_START.late], 0);
  assert.equal(coldStartCounts(page(after))[COLD_START.requests], 7);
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
  assert.throws(() => coldStartCounts(page(good, { bootGoneAt: undefined })), /loading screen/);
});

test('every count has its budget on both devices', () => {
  const budgets = JSON.parse(readFileSync(new URL('perf-budgets.json', import.meta.url), 'utf8'));
  for (const device of ['phone', 'desktop'])
    for (const name of Object.values(COLD_START))
      assert.equal(typeof budgets[device][name], 'number', `${device}: ${name}`);
});
