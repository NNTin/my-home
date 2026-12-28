import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  CATALOGUE_COLD,
  catalogueLoad,
  COLD_START,
  coldStartCounts,
  FIRST_THUMBNAIL,
  firstThumbnailAt,
  firstThumbnailTimed,
  lateScripts,
  readColdStart,
  requestsUnder,
  watchBoot,
  watchThumbnails,
} from './cold-start.mjs';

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
    [COLD_START.api]: 3,
    [COLD_START.held]: 0,
    [COLD_START.textures]: 0,
    [COLD_START.textureBytes]: 0,
  });
});

test("the texture files the first view asked for and their bytes, before the loading screen went or after, and never a pet's", () => {
  const texture = (path, startTime, encodedBodySize) => ({
    ...resource(path, startTime),
    encodedBodySize,
  });
  const counts = coldStartCounts(
    page([
      ...good,
      texture('/assets/color-512-Ab_1.webp', 1200, 48_952),
      texture('/assets/normal-1024-x-512-y.webp', 5400, 63_584),
      texture('/assets/pepper-coat-a-512-b.webp', 5020, 310_018),
    ]),
  );
  assert.equal(counts[COLD_START.textures], 2);
  assert.equal(counts[COLD_START.textureBytes], 112_536);
  assert.equal(counts[COLD_START.held], 0);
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
  assert.equal(requestsUnder(page(after)), 7);
});

test('the health poll and the live feed, which go on for as long as the page is open, are not counted', () => {
  const standing = [
    ...good,
    resource('/api/health/live', 3900),
    resource('/api/homes/home/live/stream', 4000),
    resource('/api/homes/home/live/stream', 4900),
  ];
  assert.deepEqual(coldStartCounts(page(standing)), coldStartCounts(page(good)));
  assert.equal(requestsUnder(page(standing)), requestsUnder(page(good)));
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

test('the page is watched without its performance list, which a frozen clock empties, and timed on the clock it had before one', (t) => {
  const observers = {};
  const attributes = {};
  let now = 4321;
  const globals = {
    window: {},
    document: {
      documentElement: { getAttribute: (name) => attributes[name] ?? null },
      querySelector: () => ({ src: MAIN }),
    },
    PerformanceObserver: class {
      constructor(run) {
        observers.resources = run;
      }
      observe(options) {
        observers.options = options;
      }
    },
    MutationObserver: class {
      constructor(run) {
        observers.boot = () => run([], this);
      }
      observe() {}
      disconnect() {
        observers.disconnected = true;
      }
    },
    performance: {
      getEntriesByType: () => [],
      now: () => now,
    },
  };
  for (const [name, value] of Object.entries(globals)) {
    const before = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
    t.after(() =>
      before ? Object.defineProperty(globalThis, name, before) : delete globalThis[name],
    );
  }
  watchBoot();
  globalThis.performance = { getEntriesByType: () => [], now: () => 9999 };
  assert.deepEqual(observers.options, { type: 'resource', buffered: true });
  observers.resources({ getEntries: () => [resource('/assets/main-1.js', 20, 540), ...good] });
  observers.boot();
  assert.equal(readColdStart().bootGoneAt, undefined);
  attributes['data-app-boot'] = 'ending';
  observers.boot();
  assert.equal(readColdStart().usableAt, 4321);
  assert.equal(readColdStart().bootGoneAt, undefined);
  assert.equal(observers.disconnected, undefined);
  now = 5432;
  attributes['data-app-boot'] = 'gone';
  observers.boot();
  const read = readColdStart();
  assert.equal(observers.disconnected, true);
  assert.equal(read.usableAt, 4321);
  assert.equal(read.bootGoneAt, 5432);
  assert.equal(read.main, MAIN);
  assert.equal(read.resources.length, good.length + 1);
  assert.equal(coldStartCounts({ ...read, bootGoneAt: 5000 })[COLD_START.early], 2);
});

test("the catalogue's cold load: its scripts, their bytes as sent, and those of the 3D packages", () => {
  const sent = (path, transferSize) => ({ ...resource(path, 10), transferSize });
  const load = catalogueLoad({
    resources: [
      sent('/assets/index-1.js', 50_000),
      sent('/assets/vendor-1.js', 94_000),
      sent('/assets/CatalogPage-1.js', 5_000),
      sent('/assets/index-1.css', 9_000),
      resource('/api/homes', 5),
    ],
  });
  assert.deepEqual(load, { scripts: 3, sentBytes: 149_000, packages3d: [] });
  const with3d = catalogueLoad({
    resources: [sent('/assets/index-1.js', 1), sent('/assets/viewer-vendor-Ab_1.js', 2)],
  });
  assert.deepEqual(with3d.packages3d, ['viewer-vendor-Ab_1.js']);
  assert.match(CATALOGUE_COLD, /3D packages/);
});

test("the catalogue's first thumbnail: the first picture of a type shown, not a pet's icon", (t) => {
  let listener;
  let now = 100;
  const globals = {
    window: {},
    document: {
      addEventListener: (type, run, capture) => {
        assert.deepEqual([type, capture], ['load', true]);
        listener = run;
      },
    },
    performance: { now: () => now },
  };
  for (const [name, value] of Object.entries(globals)) {
    const before = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
    t.after(() =>
      before ? Object.defineProperty(globalThis, name, before) : delete globalThis[name],
    );
  }
  const image = (src, inCard = true) => ({
    target: { tagName: 'IMG', src, closest: (selector) => (inCard ? { selector } : null) },
  });
  watchThumbnails();
  globalThis.performance = { now: () => 9999 };
  listener({ target: { tagName: 'SCRIPT' } });
  listener(image('https://home.test/icons/cat.webp'));
  listener(image('blob:https://home.test/1', false));
  assert.equal(firstThumbnailAt(), undefined);
  now = 812;
  listener(image('blob:https://home.test/2'));
  now = 900;
  listener(image('blob:https://home.test/3'));
  assert.equal(firstThumbnailAt(), 812);
  assert.match(FIRST_THUMBNAIL.cold, /first thumbnail, cold$/);
});

test("the catalogue's first thumbnail is budgeted by the nightly, cold relative to the GPU, cached in ms", () => {
  const budgets = JSON.parse(
    readFileSync(new URL('nightly-budgets.json', import.meta.url), 'utf8'),
  );
  assert.ok(budgets.relative.includes(firstThumbnailTimed('phone', 4, 'cold')));
  assert.equal(typeof budgets.absolute[firstThumbnailTimed('phone', 4, 'cached')], 'number');
});
