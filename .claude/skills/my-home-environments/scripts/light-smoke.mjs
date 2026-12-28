import {
  allowed,
  atDoor,
  BASE,
  crossed,
  daylightKnown,
  doorRoutes,
  findings,
  meanLuminance,
  mostStops,
  NEAR_DOOR,
  pastDoor,
  SHORT_STRIDE,
  SLOPE,
  STEP,
  STRIDE,
} from './brightness.mjs';
import { answeredInfrastructure } from './infrastructure.mjs';
import { recordCheck, selectParts, stopwatch } from './parts.mjs';
import { siteBase } from './site-base.mjs';
import { loadingScreenGone, SCENE } from './scene.mjs';
import { TIMEOUT } from './timeouts.mjs';
import { figure, figureStill, holding, settled, WALK_HUD } from './waits.mjs';
import { addSiteScript, explainLoads, launch } from './browser.mjs';

const token = process.env.SITE_TOKEN ?? '';
const redact = (text) => {
  let out = String(text).replace(/eyJ[\w-]+\.[\w-]+\.[\w-]+/g, '[redacted-jwt]');
  if (token.length >= 8) out = out.split(token).join('[redacted]');
  return out;
};

const failures = [];
const QUIET_MS = 1500;
const PUSH = 8;
const GENTLE_PUSH = 6;
const ARRIVED = 0.1;
const SESSION_KEY = 'my-home.walk.session';
const STRIDE_KEY = '__lightSmokeStride';

function armStride([key, x, z, far, quietMs]) {
  const state = { done: false, pressed: false, at: undefined, since: 0 };
  globalThis[key]?.stop?.();
  globalThis[key] = state;
  const pad = document.querySelector('.joystick');
  const pressed = () => {
    state.pressed = true;
    state.since = performance.now();
  };
  pad?.addEventListener('pointerdown', pressed, { once: true });
  let frame = 0;
  state.stop = () => {
    window.cancelAnimationFrame(frame);
    pad?.removeEventListener('pointerdown', pressed);
  };
  const step = () => {
    const hud = document.querySelector('[data-testid=walk-hud]');
    const now = performance.now();
    if (hud) {
      const at = [Number(hud.dataset.x), Number(hud.dataset.z)];
      if (state.at === undefined || state.at[0] !== at[0] || state.at[1] !== at[1]) {
        state.at = at;
        if (state.pressed) state.since = now;
      }
      const walked = Math.hypot(at[0] - x, at[1] - z) >= far;
      const quiet = state.pressed && now - state.since >= quietMs;
      if (walked || quiet) {
        state.done = true;
        pad?.dispatchEvent(
          new window.PointerEvent('pointercancel', { pointerId: 1, bubbles: true }),
        );
        return;
      }
    }
    frame = window.requestAnimationFrame(step);
  };
  frame = window.requestAnimationFrame(step);
}
const DEVICES = {
  phone: {
    context: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true },
    before: 0.35,
    past: 0.3,
    back: 0.1,
  },
  desktop: { context: { viewport: { width: 1280, height: 720 } }, before: 0.06, past: 0.06 },
};
const WAYS = ['inside', 'outside'];
const PARTS = Object.keys(DEVICES).flatMap((device) => WAYS.map((way) => `${device}/${way}`));

const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok   ' : 'FAIL '} ${name}${detail ? `: ${detail}` : ''}`);
  recordCheck(name, ok);
  if (!ok) failures.push(name);
};

function routed(context, host) {
  return context.route('**/*', (route) => {
    const request = route.request();
    if (new URL(request.url()).host !== host) return route.continue();
    if (answeredInfrastructure(route, host)) return;
    if (!['GET', 'HEAD'].includes(request.method())) return route.abort();
    return route.continue({
      headers: { ...request.headers(), authorization: `Bearer ${token}` },
    });
  });
}

async function luminance(page) {
  const shot = await page
    .locator(SCENE)
    .first()
    .screenshot({ animations: 'disabled', timeout: TIMEOUT.SHOT });
  const decode = async (url, mean) => {
    const image = new Image();
    await new Promise((resolve, reject) => {
      image.onload = resolve;
      image.onerror = () => reject(new Error('cannot decode the shot of the canvas'));
      image.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const drawing = canvas.getContext('2d');
    drawing.drawImage(image, 0, 0);
    return mean(drawing.getImageData(0, 0, canvas.width, canvas.height).data);
  };
  const url = `data:image/png;base64,${shot.toString('base64')}`;
  return page.evaluate(`(${decode})(${JSON.stringify(url)}, ${meanLuminance})`);
}

const onlyTheScene = (selector) => {
  let node = document.querySelector(selector);
  while (node && node !== document.documentElement) {
    for (const other of node.parentElement?.children ?? [])
      if (other !== node && other instanceof HTMLElement) other.style.opacity = '0';
    node = node.parentElement;
  }
};

async function walkRoute(browser, { device, base, host, homeId, route }) {
  const where = `on a ${device}, ${route.name}`;
  const { before, past, back } = DEVICES[device];
  const short = back !== undefined;
  const from = atDoor(route, -before);
  const context = await browser.newContext(DEVICES[device].context);
  try {
    await routed(context, host);
    await addSiteScript(
      context,
      ([key, session]) => {
        if (window.sessionStorage.getItem(key) === null)
          window.sessionStorage.setItem(
            key,
            JSON.stringify({ v: 2, value: { ...session, savedAt: Date.now() } }),
          );
      },
      [
        SESSION_KEY,
        {
          homeId,
          view: 'first',
          mode: 'manual',
          figure: {
            x: from[0],
            y: route.y,
            z: from[1],
            levelId: route.levelId,
            yaw: route.yaw,
            pitch: 0,
          },
        },
      ],
    );
    const page = explainLoads(await context.newPage());
    await page.clock.setFixedTime(new Date('2026-06-15T11:00:00Z'));
    const errors = [];
    page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
    const query = new URLSearchParams({
      walk: 'first',
      perf: '1',
      hints: 'off',
      graphics: 'default',
      quality: 'fast',
    });
    query.set('home', homeId);
    const response = await page.goto(new URL(`/?${query}`, base).href, {
      waitUntil: 'networkidle',
      timeout: TIMEOUT.PAGE,
    });
    if (new URL(page.url()).host !== host)
      throw new Error('ended on another host (login redirect?)');
    const status = response?.status() ?? 0;
    if (status >= 400)
      throw new Error(`${host} answered ${status} for the page: the environment, not the view`);
    await page.waitForSelector(SCENE, { timeout: TIMEOUT.APPEARS });
    await page.locator(WALK_HUD).waitFor({ timeout: TIMEOUT.APPEARS });
    await loadingScreenGone(page, TIMEOUT.SETTLE);
    await settled(page, { tier: 'fast' });
    const start = await figure(page);
    check(
      `${where}: the figure starts in front of the door`,
      Math.hypot(start.x - from[0], start.z - from[1]) < ARRIVED,
      `${start.x.toFixed(2)}, ${start.z.toFixed(2)}`,
    );

    const box = await page.locator('.joystick').boundingBox();
    const [cx, cy] = [box.x + box.width / 2, box.y + box.height / 2];
    await page.evaluate(onlyTheScene, SCENE);

    const stops = [];
    const began = Date.now();
    const sample = async () => {
      await figureStill(page);
      await settled(page, { tier: 'fast' });
      const at = await figure(page);
      const light = await page.evaluate(() => {
        const perf = window.__myHomePerf?.();
        return (
          perf && {
            sunLight: perf.sunLight,
            environmentLight: perf.environmentLight,
            exposure: perf.exposure,
            lightsAtEye: perf.lightsAtEye,
            lampOutput: perf.lampOutput,
          }
        );
      });
      stops.push({
        x: at.x,
        z: at.z,
        luminance: await luminance(page),
        light,
        seconds: (Date.now() - began) / 1000,
      });
      return at;
    };
    const stride = async (push, last) => {
      const far =
        short && Math.abs(pastDoor(route, [last.x, last.z])) < NEAR_DOOR ? SHORT_STRIDE : STRIDE;
      await page.evaluate(armStride, [STRIDE_KEY, last.x, last.z, far, QUIET_MS]);
      await holding(
        page,
        'the pad',
        `the figure to walk ${far} m or to stand against something`,
        `globalThis[${JSON.stringify(STRIDE_KEY)}]?.done === true`,
        undefined,
        {
          timeout: TIMEOUT.SETTLE,
          press: async () => {
            await page.mouse.move(cx, cy);
            await page.mouse.down();
            await page.mouse.move(cx, cy + Math.sign(push) * (far < STRIDE ? GENTLE_PUSH : PUSH), {
              steps: 2,
            });
          },
          release: () => page.mouse.up(),
        },
      );
    };
    const towards = async (metres, push) => {
      const way = Math.sign(-push);
      const left = (at) => (metres - pastDoor(route, [at.x, at.z])) * way;
      let at = stops.at(-1);
      const most = stops.length + mostStops(pastDoor(route, [at.x, at.z]), metres);
      while (left(at) > SHORT_STRIDE / 2 && stops.length < most) {
        await stride(push, at);
        const now = await sample();
        if (left(now) >= left(at)) break;
        at = now;
      }
    };
    await sample();
    await towards(past, -PUSH);
    const there = stops.length;
    if (back !== undefined) await towards(-back, PUSH);

    const crossings = crossed(route, stops);
    check(
      `${where}: the figure walks through the door${back === undefined ? '' : ' and back'}`,
      crossings >= (back === undefined ? 1 : 2),
      `${stops.length} stops, ${there} on the way there, ${crossings} crossings`,
    );
    const found = findings(stops);
    const brightest = Math.max(...stops.map((s) => s.luminance));
    const darkest = Math.min(...stops.map((s) => s.luminance));
    check(
      `${where}: no stop is more than ${STEP} m from the one before, and the picture's brightness changes by at most ${BASE} + ${SLOPE} a metre between them`,
      found.length === 0,
      found.length
        ? found.slice(0, 4).join('; ')
        : `brightness ${darkest.toFixed(3)} to ${brightest.toFixed(3)} over ${stops.length} stops`,
    );
    const steepest = stops.slice(1).reduce((most, stop, index) => {
      const apart = Math.hypot(stop.x - stops[index].x, stop.z - stops[index].z);
      const change = Math.abs(stop.luminance - stops[index].luminance);
      return Math.max(most, change / allowed(apart));
    }, 0);
    console.log(
      `note  ${where}: the largest change was ${(steepest * 100).toFixed(0)} % of what its step allows`,
    );
    for (const stop of stops)
      console.log(
        `stop  ${pastDoor(route, [stop.x, stop.z]).toFixed(3)} m past the door, brightness ${stop.luminance.toFixed(3)}, lamp light ${stop.light?.lampOutput?.toFixed(2) ?? '?'}, after ${stop.seconds.toFixed(0)} s`,
      );
    if (daylightKnown(stops)) {
      const outputs = stops.map((s) => s.light.lampOutput);
      console.log(
        `note  ${where}: lamp light ${Math.min(...outputs).toFixed(2)} to ${Math.max(...outputs).toFixed(2)}`,
      );
    } else {
      console.log(`skip  the light state ${where}: a build that does not report it`);
    }
    check(
      `${where}: no error on the page`,
      errors.length === 0,
      errors.slice(0, 3).map(redact).join(' | '),
    );
  } finally {
    await context.close();
  }
}

async function smoke() {
  const base = siteBase();
  const host = new URL(base).host;
  const lap = stopwatch();
  const browser = await launch();
  try {
    const context = await browser.newContext();
    const headers = { authorization: `Bearer ${token}` };
    const list = await context.request.get(new URL('/api/homes', base).href, {
      headers,
      timeout: TIMEOUT.ANSWER,
      maxRedirects: 0,
    });
    if (!list.ok()) throw new Error(`${host} answered ${list.status()} for the homes`);
    const homeId = (await list.json()).items?.[0]?.id;
    if (!homeId) throw new Error('the environment has no home');
    const answer = await context.request.get(new URL(`/api/homes/${homeId}`, base).href, {
      headers,
      timeout: TIMEOUT.ANSWER,
      maxRedirects: 0,
    });
    if (!answer.ok()) throw new Error(`${host} answered ${answer.status()} for the home`);
    const routes = doorRoutes(await answer.json());
    await context.close();
    check(
      'the home has an inner door and a door to the outside to walk through',
      routes.length === 2,
      routes.map((route) => route.name).join('; '),
    );
    lap('routes');
    const parts = selectParts('light', PARTS);
    for (const device of Object.keys(DEVICES)) {
      for (const [index, way] of WAYS.entries()) {
        if (!parts.has(`${device}/${way}`) || !routes[index]) continue;
        await walkRoute(browser, { device, base, host, homeId, route: routes[index] });
        lap(`${device}/${way}`);
      }
    }
  } finally {
    await browser.close();
  }
}

smoke().then(
  () => {
    console.log(failures.length ? `FAILED: ${failures.join('; ')}` : 'light smoke test passed');
    process.exit(failures.length ? 1 : 0);
  },
  (error) => {
    console.error(`FAILED: ${redact(error.message)}`);
    process.exit(1);
  },
);
