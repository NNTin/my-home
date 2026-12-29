import {
  allowed,
  atDoor,
  BASE,
  BLOCKING,
  crossed,
  daylightKnown,
  doorRoutes,
  findings,
  mostStops,
  MOVING_SETTLED,
  NEAR_DOOR,
  pastDoor,
  settledFindings,
  SHORT_STRIDE,
  SLOPE,
  STEP,
  STOP_NOISE,
  stopFindings,
  STOPS_PER_METRE,
  STRIDE,
  TIMES,
} from './brightness.mjs';
import { answeredInfrastructure } from './infrastructure.mjs';
import { recordCheck, selectParts, stopwatch } from './parts.mjs';
import { siteBase } from './site-base.mjs';
import { loadingScreenGone, SCENE } from './scene.mjs';
import { TIMEOUT } from './timeouts.mjs';
import { figure, figureStill, holding, settled, WALK_HUD } from './waits.mjs';
import { addSiteScript, explainLoads, launch } from './browser.mjs';
import { framesSince, lastFrame } from './light-frames.mjs';

const token = process.env.SITE_TOKEN ?? '';
const redact = (text) => {
  let out = String(text).replace(/eyJ[\w-]+\.[\w-]+\.[\w-]+/g, '[redacted-jwt]');
  if (token.length >= 8) out = out.split(token).join('[redacted]');
  return out;
};

const failures = [];
const reported = [];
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
  desktop: { context: { viewport: { width: 1280, height: 720 } }, before: 0.35, past: 0.3 },
};
const WAYS = ['inside', 'outside'];
const PRESETS = ['', 'interior'];
const partOf = (walk) =>
  [walk.device, WAYS[walk.index], walk.time, walk.preset].filter(Boolean).join('/');
const WALKS = PRESETS.flatMap((preset) =>
  Object.keys(TIMES).flatMap((time) =>
    Object.keys(DEVICES).flatMap((device) =>
      WAYS.map((way, index) => ({ time, device, preset, index })),
    ),
  ),
);

const check = (name, ok, detail = '', blocking = true) => {
  const word = ok ? 'ok' : blocking ? 'FAIL' : 'over';
  const note = ok || blocking ? '' : ' (reported, not blocking yet: brightness.mjs BLOCKING)';
  console.log(`${word.padEnd(5)} ${name}${detail ? `: ${detail}` : ''}${note}`);
  recordCheck(name, ok, word);
  if (word === 'FAIL') failures.push(name);
  if (word === 'over') reported.push(name);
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

async function walkRoute(browser, { device, time, base, host, homeId, route, preset }) {
  const where = `on a ${device}, ${route.name}, at ${time}${preset ? `, with the ${preset} preset` : ''}`;
  const blocks = (blocking) => !preset && blocking;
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
    await addSiteScript(context, () => {
      window.__myHomeFrameSampling = true;
    });
    const page = explainLoads(await context.newPage());
    await page.clock.setFixedTime(new Date(TIMES[time]));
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
    if (preset) query.set('preset', preset);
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

    const stops = [];
    const began = Date.now();
    let mark = 0;
    let strode = false;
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
      const frames = await framesSince(page, mark);
      stops.push({
        x: at.x,
        z: at.z,
        luminance: frames.settled.luma,
        linear: frames.settled.linear,
        settled: frames.settled,
        moving: strode ? frames.moving : undefined,
        strode,
        drawn: frames.drawn,
        light,
        seconds: (Date.now() - began) / 1000,
      });
      return at;
    };
    const stride = async (push, last) => {
      const far =
        short && Math.abs(pastDoor(route, [last.x, last.z])) < NEAR_DOOR ? SHORT_STRIDE : STRIDE;
      mark = await lastFrame(page);
      strode = true;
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
      blocks(BLOCKING.step[time]),
    );
    const stopped = stopFindings(stops);
    const steep = stopped.steepest;
    check(
      `${where}: between any two stops the light changes by at most ${STOP_NOISE} + ${STOPS_PER_METRE} stops a metre`,
      stopped.found.length === 0,
      stopped.found.length
        ? `${stopped.found.length} pairs over: ${stopped.found.slice(0, 3).join('; ')}`
        : `the steepest pair took ${(steep.share * 100).toFixed(0)} % of what it allows`,
      blocks(BLOCKING.stops[time]),
    );
    if (steep.a)
      console.log(
        `note  ${where}: the steepest pair: ${steep.change.toFixed(2)} stops over ${steep.apart.toFixed(3)} m, ${(steep.apart > 0 ? steep.change / steep.apart : Infinity).toFixed(2)} stops a metre`,
      );
    const still = settledFindings(stops);
    check(
      `${where}: after a stride, the settled frame's brightness is within ${MOVING_SETTLED * 100} % of the last frame drawn while moving, at the same pose`,
      still.found.length === 0,
      still.found.length
        ? still.found.slice(0, 3).join('; ')
        : `at most ${(still.largest * 100).toFixed(1)} %`,
      blocks(BLOCKING.settled[time]),
    );
    for (const missed of still.unmeasured.slice(0, 4))
      console.log(`note  ${where}: not compared: ${missed}`);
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
        `stop  ${pastDoor(route, [stop.x, stop.z]).toFixed(3)} m past the door, brightness ${stop.luminance.toFixed(3)}, light ${stop.linear.toFixed(4)}, ${stop.moving ? `while moving ${stop.moving.luma.toFixed(3)}` : 'no frame while moving'}, ${stop.drawn} frames, lamp light ${stop.light?.lampOutput?.toFixed(2) ?? '?'}, after ${stop.seconds.toFixed(0)} s`,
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
    const parts = selectParts('light', WALKS.map(partOf));
    for (const walk of WALKS) {
      const route = routes[walk.index];
      if (!parts.has(partOf(walk)) || !route) continue;
      await walkRoute(browser, { ...walk, base, host, homeId, route });
      lap(partOf(walk));
    }
  } finally {
    await browser.close();
  }
}

smoke().then(
  () => {
    if (reported.length)
      console.log(
        `note  ${reported.length} limits over, reported and not blocking: ${reported.join('; ')}`,
      );
    console.log(failures.length ? `FAILED: ${failures.join('; ')}` : 'light smoke test passed');
    process.exit(failures.length ? 1 : 0);
  },
  (error) => {
    console.error(`FAILED: ${redact(error.message)}`);
    process.exit(1);
  },
);
