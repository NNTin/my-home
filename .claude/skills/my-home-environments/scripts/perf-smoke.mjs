import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { addSiteScript, launch } from './browser.mjs';
import { clearSamples, drawReference, glTally, readTally } from './gl-tally.mjs';
import { answeredInfrastructure } from './infrastructure.mjs';
import { apiOf } from './live-feed-check.mjs';
import { dragProfile } from './perf-drag.mjs';
import { recordCheck, selectParts, stopwatch, timed } from './parts.mjs';
import { partLimits, perfPlan, sharesLive } from './perf-plan.mjs';
import { loadingScreenGone, SCENE } from './scene.mjs';
import { siteBase } from './site-base.mjs';
import { fixedDatePage, frozenPage } from './smoke-page.mjs';
import { slowFactor, TIMEOUT } from './timeouts.mjs';
import { reacted, settled, stateIs, until } from './waits.mjs';

const { SITE_TOKEN: token = '' } = process.env;
const base = siteBase();
const host = new URL(base).host;
const api = apiOf(base);
const BUDGETS = JSON.parse(readFileSync(new URL('perf-budgets.json', import.meta.url), 'utf8'));
const LIMITS = JSON.parse(readFileSync(new URL('perf-limits.json', import.meta.url), 'utf8'));
const REFERENCE_TIME = new Date('2026-06-15T11:00:00Z');
const NUDGES = 5;
const MOVES = 5;
const KEEP_ALIVE_MS = 1000;
const EXPIRED_MS = 15_000;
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

const num = (value) => (typeof value === 'object' && value !== null ? value.value : value);

function centreOf(model) {
  const points = model.rooms.flatMap((room) => room.outline.map((p) => [num(p.x), num(p.z)]));
  const span = (axis) => {
    const values = points.map((point) => point[axis]);
    return (Math.min(...values) + Math.max(...values)) / 2;
  };
  return { x: span(0), z: span(1) };
}

async function openViewer(browser, device, homeId, { open = frozenPage, live = false } = {}) {
  const context = await browser.newContext(DEVICES[device]);
  await addSiteScript(context, glTally, SCENE);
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
  const page = await open(context, REFERENCE_TIME);
  const query = new URLSearchParams({
    quality: 'fast',
    perf: '1',
    hints: 'off',
    stepdown: 'off',
    home: homeId,
  });
  const started = performance.now();
  await page.goto(new URL(`/?${query}`, base).href, {
    waitUntil: 'networkidle',
    timeout: TIMEOUT.PAGE,
  });
  await loadingScreenGone(page, TIMEOUT.SETTLE);
  await settled(page, { tier: 'fast' });
  if (open === frozenPage)
    timed(`on a ${device}: from the page's start to a settled first view`, [
      performance.now() - started,
    ]);
  return { context, page, requests, loading };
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

async function viewBudgets(device, { context, page, requests, loading }) {
  const late = await loading();
  if (late.length) {
    console.log(`      waited for ${late.length} request(s) still loading: ${late.join(', ')}`);
    await settled(page, { tier: 'fast' });
  }
  const first = await page.evaluate(() => window.__myHomePerf?.());
  counted(device, 'lamps lit in the first view', first?.litLamps);
  counted(device, 'lights casting a shadow in the first view', first?.shadowLights);
  await page.evaluate(clearSamples);
  const before = await page.evaluate(readTally);
  const asked = requests.count;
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
  timed(`on a ${device}: from an input to a settled view`, settles);
  const frame = await page.evaluate(() => window.__myHomePerf?.().medianFrameMs);
  timed(`on a ${device}: a fast frame, the app's own median`, [frame]);
}

const ACTOR_WALK_MS = 90_000;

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
  });
  await stateIs(page, 'actors', 'still', {
    what: 'the actor to settle after petting',
    timeout: TIMEOUT.SETTLE,
  });
  await settled(page, { tier: 'fast' });
  const petted = await page.evaluate(readTally);
  counted(device, 'programs linked by petting', petted.links - before.links);
  counted(device, 'requests made by petting', requests.count - asked);
  const beforeWalk = requests.count;
  await page.evaluate(clearSamples);
  await walk.focus();
  await page.keyboard.press('Enter');
  await stateIs(page, 'actors', 'moving', { what: 'the actor to walk', timeout: TIMEOUT.REACTS });
  await stateIs(page, 'actors', 'still', {
    what: 'the actor to be back at rest',
    timeout: ACTOR_WALK_MS,
  });
  await page.evaluate(() => document.activeElement?.blur());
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

async function share(homeId, at) {
  const lease = await api('POST', `/api/homes/${homeId}/live/leases`, {
    entities: [{ category: 'person', source: 'synthetic' }],
  });
  const [entityId] = lease.entityIds;
  const url = `/api/homes/${homeId}/live/leases/${lease.leaseId}`;
  const headers = { 'x-live-lease': lease.secret };
  let seq = 0;
  let x = at.x;
  let chain = Promise.resolve();
  const write = () => {
    let sent = 0;
    chain = chain.then(() => {
      sent = performance.now();
      return api(
        'PUT',
        url,
        { seq: seq++, poses: [{ entityId, pose: { position: { x, y: 0, z: at.z }, yaw: 0 } }] },
        headers,
      );
    });
    return chain.then(() => sent);
  };
  await write();
  const alive = setInterval(() => write().catch(() => {}), KEEP_ALIVE_MS);
  return {
    entityId,
    move: (to) => {
      x = to;
      return write();
    },
    stop: async () => {
      clearInterval(alive);
      await chain.catch(() => {});
    },
  };
}

const roster = (entityId, shown) =>
  `document.querySelector('[data-testid=live-roster] li[data-entity="${entityId}"]${shown ? '[data-shown="true"]' : ''}')`;

async function liveBudgets(page, homeId, model) {
  const at = centreOf(model);
  const marker = async (what) => {
    const from = performance.now();
    const shared = await share(homeId, at);
    await until(page, what, `${roster(shared.entityId, true)} !== null`, undefined, {
      timeout: TIMEOUT.REACTS,
    });
    await reacted(page);
    return { shared, ms: performance.now() - from };
  };
  const first = await marker('the first marker drawn');
  await first.shared.stop();
  await until(
    page,
    'the first marker gone',
    `${roster(first.shared.entityId)} === null`,
    undefined,
    { timeout: EXPIRED_MS },
  );
  await settled(page);
  const before = await page.evaluate(readTally);
  const again = await marker('a marker drawn again');
  const after = await page.evaluate(readTally);
  counted(
    'desktop',
    'programs linked by a live marker that comes back',
    after.links - before.links,
  );
  for (const name of after.linked.slice(before.linked.length)) console.log(`      linked: ${name}`);
  const reached = [];
  for (let move = 1; move <= MOVES; move++) {
    const to = at.x + (move % 2 ? 0.5 : -0.5);
    const from = await again.shared.move(to);
    const seen = await until(
      page,
      'the marker heading to where it was moved',
      `${roster(again.shared.entityId)}?.dataset.to?.startsWith('${to.toFixed(2)} ') === true`,
      undefined,
      { timeout: TIMEOUT.REACTS, polling: 'raf' },
    ).then(
      () => performance.now() - from,
      () => null,
    );
    reached.push(seen);
  }
  await again.shared.stop();
  timed('on a desktop: from sharing to a drawn marker', [first.ms, again.ms]);
  timed('on a desktop: from a written pose to the roster', reached);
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
        if (sharesLive(device)) {
          limits.doing('sharing a live marker');
          await liveBudgets(viewer.page, home.id, model);
        }
        await viewer.context.close();
      }
      limits.doing('opening the viewer for the drag profile');
      const dragged = await openViewer(browser, device, home.id, { open: fixedDatePage });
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
