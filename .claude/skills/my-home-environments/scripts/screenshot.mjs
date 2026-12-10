import { writeFileSync } from 'node:fs';
import { answeredInfrastructure } from './infrastructure.mjs';
import { costMeter, shuffler } from './load-costs.mjs';
import { cpuProfile, glCallLog, glCalls, longTaskLog, longTasks } from './page-profile.mjs';
import { siteBase } from './site-base.mjs';
import { stopwatch } from './parts.mjs';
import { loadingScreenGone, SCENE, waitForViewerSurface } from './scene.mjs';
import { TIMEOUT } from './timeouts.mjs';
import { figure, figureStill, holding, imagesShown, settled as viewSettled } from './waits.mjs';
import { addSiteScript, launch, playwright, playwrightVersion } from './browser.mjs';

const SETTLE_MS = 1000;
const REFERENCE_TIME = new Date('2026-06-15T11:00:00Z');
const JITTER_MS = Number(process.env.SCREENSHOT_JITTER_MS ?? 0);

const token = process.env.SITE_TOKEN ?? '';

const redact = (text) => {
  let out = String(text).replace(/eyJ[\w-]+\.[\w-]+\.[\w-]+/g, '[redacted-jwt]');
  if (token.length >= 8) out = out.split(token).join('[redacted]');
  return out;
};

const RECENT_MS = 5000;

function busyNetwork(page) {
  const inFlight = new Map();
  const started = [];
  page.on('request', (request) => {
    inFlight.set(request, Date.now());
    started.push({ at: Date.now(), url: request.url() });
  });
  page.on('requestfinished', (request) => inFlight.delete(request));
  page.on('requestfailed', (request) => inFlight.delete(request));
  const path = (url) => redact(new URL(url).pathname);
  return () => {
    const now = Date.now();
    const open = [...inFlight].map(([request, since]) => ({ request, since }));
    console.log(`network at the timeout: ${open.length} request(s) in flight`);
    for (const { request, since } of open.slice(0, 10)) {
      const { requestStart = -1, responseStart = -1 } = request.timing?.() ?? {};
      const sent = requestStart < 0 ? 'not sent yet' : `sent after ${Math.round(requestStart)} ms`;
      const answer =
        responseStart < 0 ? 'no answer' : `answered after ${Math.round(responseStart)} ms`;
      console.log(
        `  in flight ${request.method()} ${path(request.url())} for ${now - since} ms: ${sent}, ${answer}`,
      );
    }
    const recent = started.filter(({ at }) => now - at <= RECENT_MS);
    const counted = new Map();
    for (const { url } of recent) counted.set(path(url), (counted.get(path(url)) ?? 0) + 1);
    console.log(
      `  ${recent.length} request(s) started in the last ${RECENT_MS / 1000} s, of ${started.length}`,
    );
    for (const [where, n] of [...counted].sort((a, b) => b[1] - a[1]).slice(0, 8))
      console.log(`  started ${n}x ${where}`);
  };
}

async function check() {
  console.log(`playwright ${playwrightVersion()}`);
  console.log(`chromium ${playwright().chromium.executablePath()}`);
  const browser = await launch();
  console.log(`headless launch ok: chromium ${browser.version()}`);
  await browser.close();
}

async function settled(page) {
  const quality = new URL(page.url()).searchParams.get('quality');
  const tier = quality === 'auto' || quality === 'beautiful' ? 'beautiful' : undefined;
  await viewSettled(page, { tier }).catch((error) => console.log(`warning: ${error.message}`));
}

async function shown(page, viewer) {
  if (viewer) return settled(page);
  await imagesShown(page).catch((error) => console.log(`warning: ${error.message}`));
}

const AMOUNT = /^(\d+(?:\.\d+)?)(m|deg)$/;

const reached = ([from, metres, degrees]) => {
  const { dataset } = document.querySelector('[data-testid=walk-hud]');
  const walked = Math.hypot(Number(dataset.x) - from.x, Number(dataset.z) - from.z);
  const turn = Math.abs(Number(dataset.yaw) - from.yaw) % (2 * Math.PI);
  const turned = (Math.min(turn, 2 * Math.PI - turn) * 180) / Math.PI;
  return walked >= metres || turned >= degrees;
};

async function hold(page, key, amount, press, release) {
  const [, value, unit] = AMOUNT.exec(String(amount)) ?? [];
  if (value === undefined)
    throw new Error(`${amount}: an amount is metres or degrees, e.g. 3m or 90deg`);
  const from = await figure(page);
  if (!from)
    throw new Error('--pad and --key walk the figure: open walk mode, e.g. --path /?walk=first');
  const limits = unit === 'm' ? [Number(value), Infinity] : [Infinity, Number(value)];
  await holding(page, key, `the figure to have gone ${amount}`, reached, [from, ...limits], {
    press,
    release,
  });
  await figureStill(page);
}

async function runActions(page, actions, settle, viewer) {
  let paused = false;
  for (const action of actions) {
    const selector = action.click ?? action.clickIfPresent;
    if (selector !== undefined) {
      const target = page.locator(selector).first();
      if (action.clickIfPresent !== undefined && !(await target.isVisible())) continue;
      console.log(`click ${selector}`);
      await target.click({ timeout: TIMEOUT.REACTS });
    } else if (action.pad) {
      const [dx, dy, amount] = action.pad;
      const box = await page.locator('.joystick').first().boundingBox({ timeout: TIMEOUT.REACTS });
      const x = box.x + box.width / 2;
      const y = box.y + box.height / 2;
      console.log(`pad ${dx},${dy} for ${amount}`);
      await hold(
        page,
        'pad',
        amount,
        async () => {
          await page.mouse.move(x, y);
          await page.mouse.down();
          await page.mouse.move(x + dx, y + dy, { steps: 5 });
        },
        () => page.mouse.up(),
      );
    } else if (action.key) {
      const [key, amount] = action.key;
      console.log(`key ${key} for ${amount}`);
      await hold(page, key, amount);
    } else if (action.drag) {
      const [dx, dy] = action.drag;
      if (settle && !paused) {
        await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));
        paused = true;
      }
      const box = await page.locator(SCENE).first().boundingBox();
      const x = box.x + box.width / 2;
      const y = box.y + box.height / 2;
      console.log(`drag ${dx},${dy}`);
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + dx, y + dy, { steps: 20 });
      await page.mouse.up();
    }
    if (paused) await page.clock.runFor(SETTLE_MS);
    else await shown(page, viewer);
  }
  return paused;
}

async function shoot([out, target, width, height, actions = '[]', touch = '', canvas = '']) {
  const base = siteBase();
  const host = new URL(base).host;
  const lap = stopwatch();
  const browser = await launch();
  try {
    const context = await browser.newContext({
      viewport: { width: Number(width), height: Number(height) },
      ...(touch === 'touch' && { hasTouch: true, isMobile: true }),
    });
    const shuffle = shuffler(JITTER_MS);
    await context.route('**/*', (route) => {
      const request = route.request();
      if (new URL(request.url()).host !== host) return route.continue();
      if (answeredInfrastructure(route, host)) return;
      if (!['GET', 'HEAD'].includes(request.method())) return route.abort();
      const headers = { ...request.headers(), authorization: `Bearer ${token}` };
      if (!JITTER_MS) return route.continue({ headers });
      return shuffle.pass(route, { headers });
    });
    await addSiteScript(context, longTaskLog);
    await addSiteScript(context, glCallLog);
    const page = await context.newPage();
    shuffle.watch(page);
    const cost = await costMeter(context, page, (url) => redact(new URL(url).pathname));
    const profile = await cpuProfile(page, { intervalUs: 5000 });
    const stuck = async () => {
      busy();
      const tasks = await longTasks(page, TIMEOUT.REACTS);
      if (tasks === null) {
        console.log(`page main thread: no answer within ${TIMEOUT.REACTS / 1000} s, it is blocked`);
        return;
      }
      await cost('until the timeout');
      const total = tasks.reduce((sum, { ms }) => sum + ms, 0);
      const longest = [...tasks].sort((a, b) => b.ms - a.ms).slice(0, 5);
      console.log(
        `long tasks: ${tasks.length}, ${(total / 1000).toFixed(1)} s; longest ${longest.map(({ at, ms }) => `${ms} ms at ${at}`).join(', ')}`,
      );
      const calls = (await glCalls(page, TIMEOUT.REACTS)) ?? {};
      const slowest = Object.entries(calls)
        .sort((a, b) => b[1].ms - a[1].ms)
        .slice(0, 8)
        .map(
          ([name, { n, ms, max, maxAt, px }]) =>
            `${name} ${n}× ${Math.round(ms)} ms (longest ${Math.round(max)} ms at ${Math.round(maxAt)})${px ? `, ${(px / 1e6).toFixed(1)} Mpx` : ''}`,
        );
      console.log(`WebGL calls by time: ${slowest.join('; ') || 'none'}`);
      const stacks = await profile((url) =>
        fetch(url, { headers: { authorization: `Bearer ${token}` } }).then((r) => r.text()),
      );
      for (const stack of stacks) console.log(`page CPU: ${redact(stack)}`);
    };
    const inputs = JSON.parse(actions);
    if (canvas === 'canvas') {
      if (inputs.some((action) => action.drag)) await page.clock.install({ time: REFERENCE_TIME });
      await page.clock.setFixedTime(REFERENCE_TIME);
    }
    lap('launch');
    const errors = [];
    page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(`console: ${message.text()}`);
    });

    const busy = busyNetwork(page);
    const response = await page
      .goto(new URL(target, base).href, { waitUntil: 'networkidle', timeout: TIMEOUT.PAGE })
      .catch(async (error) => {
        await stuck();
        throw error;
      });
    const finalHost = new URL(page.url()).host;
    console.log(`final host ${finalHost}, status ${response?.status() ?? 'none'}`);
    if (finalHost !== host) throw new Error(`ended on ${finalHost}, not ${host} (login redirect?)`);
    const status = response?.status() ?? 0;
    if (status >= 400)
      throw new Error(`${host} answered ${status} for the page: the environment, not the view`);
    const viewer = new URL(page.url()).pathname === '/';
    if (viewer)
      await waitForViewerSurface(page, TIMEOUT.APPEARS).catch(async (error) => {
        await stuck();
        throw error;
      });
    else await page.waitForSelector('h1', { timeout: TIMEOUT.APPEARS });
    lap('load');
    await profile(async () => '');
    await cost('load');
    console.log(`title ${await page.title()}`);
    await loadingScreenGone(page, TIMEOUT.PAGE).catch(() =>
      console.log('warning: the loading screen is still up'),
    );
    await shown(page, viewer);
    lap('settle');
    await cost('settle');
    const paused = await runActions(page, inputs, canvas === 'canvas', viewer);
    lap('actions');
    if (canvas === 'canvas') {
      await page.addStyleTag({
        content: `* { visibility: hidden !important; } ${SCENE} { visibility: visible !important; }`,
      });
      if (!paused) await settled(page);
      if (paused) {
        const { x, y, width, height } = await page.locator(SCENE).first().boundingBox();
        const cdp = await context.newCDPSession(page);
        const { data } = await cdp.send('Page.captureScreenshot', {
          format: 'png',
          clip: { x, y, width, height, scale: 1 },
        });
        writeFileSync(out, Buffer.from(data, 'base64'));
      } else {
        await page
          .locator(SCENE)
          .first()
          .screenshot({ path: out, animations: 'disabled', timeout: TIMEOUT.SHOT });
      }
    } else {
      await page.screenshot({ path: out, timeout: TIMEOUT.SHOT });
    }
    lap('shot');
    console.log(`errors ${errors.length ? '' : 'none'}`);
    for (const error of errors.slice(0, 10)) console.log(`  ${redact(error)}`);
    console.log(`screenshot ${out}`);
  } finally {
    await browser.close();
  }
}

const args = process.argv.slice(2);
(args[0] === '--check' ? check() : shoot(args)).catch((error) => {
  console.error(`FAILED: ${redact(error.message)}`);
  process.exit(1);
});
