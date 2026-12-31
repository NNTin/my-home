import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { addSiteScript, launch } from './browser.mjs';
import {
  coldStartCounts,
  lateScripts,
  readColdStart,
  requestsUnder,
  watchBoot,
} from './cold-start.mjs';
import { clearSamples, drawReference, glTally, readTally } from './gl-tally.mjs';
import { frontPaintCold } from './front-paint.mjs';
import { answeredInfrastructure } from './infrastructure.mjs';
import { apiOf } from './live-feed-check.mjs';
import { cameraBudgets } from './perf-camera.mjs';
import { catalogueCold } from './perf-catalogue.mjs';
import { dragProfile } from './perf-drag.mjs';
import { liveBudgets } from './perf-live.mjs';
import { recordCheck, selectParts, stopwatch, timed } from './parts.mjs';
import { framesCounted, lightChecks, measureGaps, ratioOfWhatIf } from './perf-measure-table.mjs';
import { MEASURE_DEVICE, partLimits, perfPlan, sharesLive, viewerPage } from './perf-plan.mjs';
import { shortWalk, WALK_POLL_MS } from './perf-walk.mjs';
import { loadingScreenGone, SCENE } from './scene.mjs';
import { siteBase } from './site-base.mjs';
import { slowFactor, TIMEOUT } from './timeouts.mjs';
import { settled, stateIs, until } from './waits.mjs';

const { SITE_TOKEN: token = '' } = process.env;
const base = siteBase();
const host = new URL(base).host;
const api = apiOf(base);
const BUDGETS = JSON.parse(readFileSync(new URL('perf-budgets.json', import.meta.url), 'utf8'));
const LIMITS = JSON.parse(readFileSync(new URL('perf-limits.json', import.meta.url), 'utf8'));
const REFERENCE_TIME = new Date('2026-06-15T11:00:00Z');
const NUDGES = 5;
const DEVICES = {
  phone: {
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    deviceScaleFactor: 2,
  },
  desktop: { viewport: { width: 1280, height: 800 } },
};

const failures = [];
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok   ' : 'FAIL '} ${name}${detail === '' ? '' : `: ${detail}`}`);
  recordCheck(name, ok);
  if (!ok) failures.push(name);
};

const measured = new Set();
function counted(device, name, value) {
  const budget = BUDGETS[device]?.[name];
  measured.add(`${device}: ${name}`);
  console.log(`count  on a ${device}: ${name}\t${value}\t${budget ?? 'none'}`);
  check(
    `on a ${device}: ${name}, exactly as budgeted`,
    value === budget,
    `measured ${value}, budget ${budget ?? 'none: add it to perf-budgets.json'}`,
  );
}

const viewerQuery = (homeId) =>
  new URLSearchParams({
    quality: 'fast',
    perf: '1',
    hints: 'off',
    graphics: 'default',
    stepdown: 'off',
    home: homeId,
  });

async function openViewer(browser, device, homeId, { live = false, timesStart = true } = {}) {
  const context = await browser.newContext(DEVICES[device]);
  await addSiteScript(context, glTally, SCENE);
  await addSiteScript(context, watchBoot);
  const requests = { count: 0 };
  const loading = inFlight(context);
  await context.route('**/*', (route) => {
    const request = route.request();
    if (new URL(request.url()).host !== host) return route.continue();
    if (answeredInfrastructure(route, host, { live })) return;
    if (!['GET', 'HEAD'].includes(request.method())) return route.abort();
    requests.count++;
    return route.continue({ headers: { ...request.headers(), authorization: `Bearer ${token}` } });
  });
  const page = await viewerPage(context, REFERENCE_TIME);
  const query = viewerQuery(homeId);
  const started = performance.now();
  await page.goto(new URL(`/?${query}`, base).href, {
    waitUntil: 'networkidle',
    timeout: TIMEOUT.PAGE,
  });
  await loadingScreenGone(page, TIMEOUT.SETTLE);
  await settled(page, { tier: 'fast' });
  if (timesStart)
    timed(`on a ${device}: from the page's start to a settled first view`, [
      performance.now() - started,
    ]);
  const cold = await page.evaluate(readColdStart);
  if (timesStart)
    timed(`on a ${device}: from the page's start to a usable first view`, [cold.usableAt]);
  return { context, page, requests, loading, cold };
}

async function nudge(page, context, device, turn) {
  const frames = await page.evaluate(() => window.__myHomePerf?.().frames ?? 0);
  const canvas = await page.locator(SCENE).first().boundingBox();
  const x = canvas.x + canvas.width / 2;
  const y = canvas.y + canvas.height * 0.4;
  const way = turn % 2 ? -1 : 1;
  if (device === 'phone') {
    const finger = await context.newCDPSession(page);
    const touch = (type, dx = 0) =>
      finger.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: type === 'touchEnd' ? [] : [{ x: Math.round(x + dx), y: Math.round(y) }],
      });
    await touch('touchStart');
    for (let step = 1; step <= 4; step++) await touch('touchMove', way * step * 10);
    await touch('touchEnd');
    await finger.detach();
  } else {
    await page.mouse.move(x, y);
    await page.mouse.wheel(0, way * 120);
  }
  await until(
    page,
    'a frame drawn for the input',
    (n) => window.__myHomePerf?.().frames > n,
    frames,
    {
      timeout: TIMEOUT.REACTS,
    },
  );
}

function inFlight(context) {
  const open = new Map();
  const idle = new EventTarget();
  const ours = (request) => {
    const url = new URL(request.url());
    return url.host === host && !/\/live\/stream$/.test(url.pathname);
  };
  context.on('request', (request) => ours(request) && open.set(request, performance.now()));
  for (const ended of ['requestfinished', 'requestfailed'])
    context.on(ended, (request) => {
      open.delete(request);
      if (!open.size) idle.dispatchEvent(new Event('idle'));
    });
  return async () => {
    if (!open.size) return [];
    const pending = [...open.keys()].map((request) => new URL(request.url()).pathname);
    await once(idle, 'idle', { signal: AbortSignal.timeout(TIMEOUT.APPEARS) }).catch(() =>
      console.log(`      still loading after ${TIMEOUT.APPEARS / 1000} s: ${open.size} request(s)`),
    );
    return pending;
  };
}

async function viewBudgets(device, { context, page, requests, loading, cold }) {
  for (const [name, value] of Object.entries(coldStartCounts(cold))) counted(device, name, value);
  console.log(
    `      on a ${device}: ${requestsUnder(cold)} requests under the loading screen; scripts requested late: ${lateScripts(cold).join(', ') || 'none'}`,
  );
  const late = await loading();
  if (late.length) {
    console.log(`      waited for ${late.length} request(s) still loading: ${late.join(', ')}`);
    await settled(page, { tier: 'fast' });
  }
  const { images } = await page.evaluate(readTally);
  counted(device, 'texture images uploaded by one frame of the cold start, at most', images.most);
  console.log(
    `      on a ${device}: ${images.frames} frames uploaded a texture image, ${images.outside} images were uploaded outside a frame; the first view was usable at ${Math.round(cold.usableAt)} ms, the loading screen gone at ${Math.round(cold.bootGoneAt)} ms`,
  );
  const first = await page.evaluate(() => window.__myHomePerf?.());
  counted(device, 'lamps lit in the first view', first?.litLamps);
  counted(device, 'lights casting a shadow in the first view', first?.shadowLights);
  const hud = await page.evaluate(() => window.SakugaFX?.stats);
  counted(device, 'front-layer paints over the whole viewport during the cold start', hud?.full);
  counted(device, 'front-layer paints at the full frame rate during the cold start', hud?.unpaced);
  const { viewport, deviceScaleFactor = 1 } = DEVICES[device];
  const whole = viewport.width * viewport.height * deviceScaleFactor ** 2;
  const share = hud?.paints ? (hud.pixels / hud.paints / whole) * 100 : 0;
  console.log(
    `      on a ${device}: the front layer repainted ${hud?.pixels} pixels in ${hud?.paints} paints during the cold start (${hud?.held} frames held back), ${share.toFixed(1)}% of the viewport each`,
  );
  counted(device, 'houses built by loading the page', first?.sceneSteps.house?.runs);
  await page.evaluate(clearSamples);
  const before = await page.evaluate(readTally);
  const asked = requests.count;
  const rendered = await page.evaluate(() => window.__myHomePerf?.().viewerRenders);
  const settles = [];
  for (let turn = 0; turn < NUDGES; turn++) {
    const from = performance.now();
    await nudge(page, context, device, turn);
    await settled(page, { tier: 'fast' });
    settles.push(performance.now() - from);
  }
  const after = await page.evaluate(readTally);
  check(
    `on a ${device}: moving the view drew frames to measure`,
    after.draws > before.draws,
    `${after.draws - before.draws} draw calls`,
  );
  counted(device, 'samples per pixel of a fast frame', after.samples);
  counted(device, 'programs linked by moving the view', after.links - before.links);
  for (const name of after.linked.slice(before.linked.length)) console.log(`      linked: ${name}`);
  counted(device, 'requests made by moving the view', requests.count - asked);
  const renders = await page.evaluate(() => window.__myHomePerf?.().viewerRenders);
  counted(device, 'Viewer renders made by moving the view', renders - rendered);
  timed(`on a ${device}: from an input to a settled view`, settles);
  const frame = await page.evaluate(() => window.__myHomePerf?.().medianFrameMs);
  timed(`on a ${device}: a fast frame, the app's own median`, [frame]);
}

async function actorBudgets(device, { page, requests }) {
  const walk = page.locator('[data-testid=actor-roster] button').first();
  const there = (await walk.count()) > 0;
  check(`on a ${device}: the home has an actor to send for a walk`, there);
  if (!there) return;
  await stateIs(page, 'models', 'ready', {
    what: 'the models to be ready',
    timeout: TIMEOUT.SETTLE,
  });
  await settled(page, { tier: 'fast' });
  await page.evaluate(clearSamples);
  const before = await page.evaluate(readTally);
  const asked = requests.count;
  const pet = page.getByRole('button', { name: /^Pet / }).first();
  await pet.focus();
  await page.keyboard.press('Enter');
  await stateIs(page, 'actors', 'moving', {
    what: 'the actor to react to petting',
    timeout: TIMEOUT.REACTS,
    polling: WALK_POLL_MS,
  });
  await stateIs(page, 'actors', 'still', {
    what: 'the actor to settle after petting',
    timeout: TIMEOUT.SETTLE,
    polling: WALK_POLL_MS,
  });
  await settled(page, { tier: 'fast' });
  const petted = await page.evaluate(readTally);
  counted(device, 'programs linked by petting', petted.links - before.links);
  counted(device, 'requests made by petting', requests.count - asked);
  const beforeWalk = requests.count;
  await page.evaluate(clearSamples);
  if (!(await shortWalk(device, page, check))) return;
  await settled(page, { tier: 'fast' });
  const after = await page.evaluate(readTally);
  check(
    `on a ${device}: the walking actor drew frames to measure`,
    after.draws > petted.draws,
    `${after.draws - petted.draws} draw calls`,
  );
  counted(device, 'programs linked by an actor that walks', after.links - petted.links);
  for (const name of after.linked.slice(petted.linked.length)) console.log(`      linked: ${name}`);
  counted(device, 'requests made by an actor that walks', requests.count - beforeWalk);
  const frame = await page.evaluate(() => window.__myHomePerf?.().medianFrameMs);
  timed(`on a ${device}: a fast frame with an actor walking, the app's own median`, [frame]);
}

async function measureChecks(browser, homeId) {
  const context = await browser.newContext(DEVICES[MEASURE_DEVICE]);
  await context.route('**/*', (route) => {
    const request = route.request();
    if (new URL(request.url()).host !== host) return route.continue();
    if (answeredInfrastructure(route, host)) return;
    if (!['GET', 'HEAD'].includes(request.method())) return route.abort();
    return route.continue({ headers: { ...request.headers(), authorization: `Bearer ${token}` } });
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const query = new URLSearchParams({ perf: 'measure', run: '2', soak: '2', home: homeId });
  try {
    await page.goto(new URL(`/?${query}`, base).href, { timeout: TIMEOUT.PAGE });
    const done = page.locator('[data-measure=done] textarea[name=table]');
    await done.waitFor({ timeout: LIMITS.measure * 1000 * slowFactor() });
    const table = await done.inputValue();
    for (const line of table.split('\n')) console.log(`      ${line}`);
    const gaps = measureGaps(table);
    check('the measure page: its table is complete', !gaps.length, gaps.join('; '));
    check(
      'the measure page: the fast first view counted the frames it drew',
      framesCounted(table) > 0,
      `${framesCounted(table)} frames`,
    );
    check(
      'the measure page: its pixel ratio what-if drew at ratio 1',
      ratioOfWhatIf(table) === 1,
      `drawn at ${ratioOfWhatIf(table)}`,
    );
    const { linked, firstFrames } = lightChecks(table);
    counted(MEASURE_DEVICE, 'programs linked by the light what-ifs of the measure page', linked);
    timed('the measure page: the first frame after a light change', firstFrames);
    check('the measure page: logs no page error', !errors.length, errors[0] ?? '');
  } finally {
    await context.close();
  }
}

async function main() {
  const [home] = (await api('GET', '/api/homes')).items ?? [];
  if (!home) throw new Error('the environment has no home');
  const model = await api('GET', `/api/homes/${home.id}`);
  const lap = stopwatch();
  limits.next(plan.parts[0]);
  limits.doing('starting the browser');
  const browser = await launch();
  try {
    for (const [index, device] of devices.entries()) {
      if (!plan.dragOnly) {
        limits.doing('opening the viewer');
        const viewer = await openViewer(browser, device, home.id, { live: sharesLive(device) });
        limits.doing('measuring the first view and moving it');
        await viewBudgets(device, viewer);
        limits.doing('petting an actor and sending it for a walk');
        await actorBudgets(device, viewer);
        if (device === 'desktop') {
          limits.doing('turning a camera');
          await cameraBudgets(viewer, { check, counted });
        }
        if (sharesLive(device)) {
          limits.doing('sharing a live marker');
          await liveBudgets(viewer.page, { base, homeId: home.id, model, counted });
        }
        await viewer.context.close();
        if (device === 'phone') {
          limits.doing('loading the catalogue cold, then cached');
          await catalogueCold(browser, {
            device,
            viewport: DEVICES[device],
            homeId: home.id,
            site: { base, host, token },
            counted,
          });
          limits.doing('tracing the effects layer in a cold start at 4x CPU');
          await frontPaintCold(browser, {
            viewport: DEVICES[device],
            path: `/?${viewerQuery(home.id)}`,
            site: { base, host, token },
            check,
          });
        }
      }
      limits.doing('opening the viewer for the drag profile');
      const dragged = await openViewer(browser, device, home.id, { timesStart: false });
      limits.doing('profiling a drag');
      await dragProfile(device, dragged, check);
      await dragged.context.close();
      lap(`perf/${device}`);
      limits.next(plan.parts[index + 1]);
    }
    if (!plan.dragOnly) {
      limits.doing('drawing the reference scene');
      const reference = await browser.newContext(DEVICES.desktop);
      const page = await reference.newPage();
      await page.setContent('<canvas id="reference" width="1280" height="800"></canvas>');
      timed('reference: a fixed WebGL scene, one frame', await page.evaluate(drawReference));
      await reference.close();
      lap('perf/reference');
    }
    if (plan.parts.includes('measure')) {
      limits.next('measure');
      limits.doing('running the measure page');
      await measureChecks(browser, home.id);
      lap('perf/measure');
    }
  } finally {
    limits.stop();
    await browser.close();
  }
  if (plan.dragOnly) return;
  const unmeasured = Object.entries(BUDGETS)
    .filter(([device]) => devices.includes(device))
    .flatMap(([device, names]) => Object.keys(names).map((name) => `${device}: ${name}`))
    .filter((name) => !measured.has(name));
  check(
    'every budget of perf-budgets.json was measured',
    !unmeasured.length,
    unmeasured.join(', '),
  );
}

const mine = selectParts('perf', Object.keys(DEVICES));
const devices = Object.keys(DEVICES).filter((device) => mine.has(device));
const limits = partLimits(LIMITS, {
  factor: slowFactor(),
  fail: (message) => {
    console.log(`FAILED: ${message}`);
    process.exit(1);
  },
});
let plan;

try {
  plan = perfPlan(devices, process.env.PERF_ONLY);
  await main();
} catch (error) {
  failures.push(error.message);
  console.log(`FAILED: ${error.message}`);
}
if (failures.length) {
  console.log(`FAILED: ${failures.length} check(s): ${failures.join('; ')}`);
  process.exit(1);
}
