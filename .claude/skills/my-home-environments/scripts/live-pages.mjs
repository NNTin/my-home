import { addSiteScript, explainLoads } from './browser.mjs';
import { answeredInfrastructure } from './infrastructure.mjs';
import { loadingScreenGone, SCENE } from './scene.mjs';
import { TIMEOUT } from './timeouts.mjs';
import { chunkLoaded, settled, stateIs, WALK_HUD } from './waits.mjs';

const SESSION_KEY = 'my-home.walk.session';
const LIVE_PATH = /^\/api\/homes\/[^/]+\/live\//;
const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
const DESKTOP = { viewport: { width: 1280, height: 720 } };

export async function viewerContext(browser, { host, token, phone = false, session, writes }) {
  const context = await browser.newContext(phone ? PHONE : DESKTOP);
  context.on('console', (message) => {
    if (message.type() === 'warning' && /webgl|context/i.test(message.text()))
      console.log(`      (warning on a ${phone ? 'phone' : 'desktop'} page: ${message.text()})`);
  });
  const state = { dropping: false, writes: [] };
  await context.route('**/*', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.host !== host) return route.continue();
    if (answeredInfrastructure(route, host, { live: true })) return;
    const live = LIVE_PATH.test(url.pathname);
    if (live && request.method() !== 'GET')
      state.writes.push({ at: performance.now(), method: request.method(), cut: state.dropping });
    if (live && state.dropping && request.method() !== 'GET') return route.abort('aborted');
    if (!['GET', 'HEAD'].includes(request.method()) && !live) {
      writes.push(`${request.method()} ${url.pathname}`);
      return route.abort('aborted');
    }
    return route.continue({ headers: { ...request.headers(), authorization: `Bearer ${token}` } });
  });
  await addSiteScript(context, () => {
    const sources = new WeakMap();
    const attached = new WeakMap();
    const links = [];
    window.__liveLinks = links;
    const gl = WebGL2RenderingContext.prototype;
    const { shaderSource, attachShader, linkProgram } = gl;
    gl.shaderSource = function (shader, source) {
      sources.set(shader, source);
      return shaderSource.call(this, shader, source);
    };
    gl.attachShader = function (program, shader) {
      attached.set(program, [...(attached.get(program) ?? []), shader]);
      return attachShader.call(this, program, shader);
    };
    const deletes = [];
    window.__liveDeletes = deletes;
    const { deleteProgram } = gl;
    gl.deleteProgram = function (program) {
      deletes.push({
        at: performance.timeOrigin + performance.now(),
        size: (attached.get(program) ?? []).map((shader) => sources.get(shader) ?? '').join('\n')
          .length,
        stack: (new Error().stack ?? '')
          .split('\n')
          .slice(2, 9)
          .map((line) => line.trim()),
      });
      return deleteProgram.call(this, program);
    };
    gl.linkProgram = function (program) {
      const text = (attached.get(program) ?? [])
        .map((shader) => sources.get(shader) ?? '')
        .join('\n');
      links.push({
        at: performance.timeOrigin + performance.now(),
        name: /SHADER_NAME (\S+)/.exec(text)?.[1] ?? `? ${text.length} «${text.slice(0, 60)}»`,
        stack: (new Error().stack ?? '')
          .split('\n')
          .slice(2, 7)
          .map((line) => line.trim()),
        defines: [
          ...new Set(
            (text.match(/^#define [A-Z_0-9]+(?: \S{1,12})?$/gm) ?? []).map((d) => d.slice(8)),
          ),
        ],
      });
      return linkProgram.call(this, program);
    };
  });
  if (session)
    await addSiteScript(
      context,
      ([key, value]) => {
        if (window.sessionStorage.getItem(key) === null)
          window.sessionStorage.setItem(key, JSON.stringify({ ...value, savedAt: Date.now() }));
      },
      [SESSION_KEY, session],
    );
  return { context, state };
}

export async function open(context, base, homeId, walking) {
  const page = explainLoads(await context.newPage());
  const query = new URLSearchParams({ hints: 'off', quality: 'fast', home: homeId });
  if (walking) query.set('walk', 'first');
  await page.goto(new URL(`/?${query}`, base).href, {
    waitUntil: 'networkidle',
    timeout: TIMEOUT.PAGE,
  });
  await loadingScreenGone(page, TIMEOUT.SETTLE);
  await page.waitForSelector(SCENE, { timeout: TIMEOUT.APPEARS }).catch(async (error) => {
    const seen = await page.evaluate(
      (scene) => ({
        states: Object.fromEntries(
          [...document.documentElement.attributes]
            .filter(({ name }) => name.startsWith('data-app-'))
            .map(({ name, value }) => [name, value]),
        ),
        scenes: [...document.querySelectorAll(scene)].map((c) => {
          const r = c.getBoundingClientRect();
          return `${Math.round(r.width)}x${Math.round(r.height)}`;
        }),
        effects: document.querySelectorAll('.sakuga-fx').length,
        boot: document.querySelector('#boot') !== null,
      }),
      SCENE,
    );
    console.log(`      (no 3D view on ${page.url()}: ${JSON.stringify(seen)})`);
    throw error;
  });
  if (walking) await page.locator(WALK_HUD).waitFor({ timeout: TIMEOUT.APPEARS });
  await settled(page, { tier: 'fast' });
  return page;
}

export async function enterWalk(page, base, homeId) {
  await page.goto(new URL(`/?walk=first&hints=off&quality=fast&home=${homeId}`, base).href, {
    waitUntil: 'networkidle',
    timeout: TIMEOUT.PAGE,
  });
  await page.locator(WALK_HUD).waitFor({ timeout: TIMEOUT.APPEARS });
}

export async function reloadViewer(page) {
  await page.reload({ waitUntil: 'networkidle', timeout: TIMEOUT.PAGE });
  await loadingScreenGone(page, TIMEOUT.SETTLE);
  await chunkLoaded(page, 'live-layer');
  await stateIs(page, 'feed', 'open', { what: 'the live feed to open', timeout: TIMEOUT.APPEARS });
}

export async function streamLog(page) {
  const network = [];
  const cdp = await page.context().newCDPSession(page);
  cdp.on('Network.eventSourceMessageReceived', ({ data }) =>
    network.push({
      at: performance.timeOrigin + performance.now(),
      type: /"type":"(\w+)"/.exec(data)?.[1],
    }),
  );
  await cdp.send('Network.enable');
  await page.evaluate(() => {
    const log = { applied: [], feed: [], long: [] };
    globalThis.__liveLog = log;
    const now = () => performance.timeOrigin + performance.now();
    new MutationObserver((changes) => {
      for (const { target, attributeName } of changes)
        if (attributeName === 'data-received')
          log.applied.push({ at: now(), received: target.getAttribute('data-received') });
        else log.feed.push({ at: now(), feed: target.getAttribute('data-app-feed') });
    }).observe(document.documentElement, {
      subtree: true,
      attributes: true,
      attributeFilter: ['data-received', 'data-app-feed'],
    });
    new PerformanceObserver((list) => {
      for (const task of list.getEntries())
        log.long.push({
          at: performance.timeOrigin + task.startTime,
          took: Math.round(task.duration),
        });
    }).observe({ type: 'longtask' });
  });
  return async (from, to) => {
    const inside = ({ at }) => at >= from && at <= to;
    const rel = ({ at, ...rest }) => ({ ms: Math.round(at - from), ...rest });
    const seen = await page.evaluate(() => globalThis.__liveLog);
    const links = await page.evaluate(() => window.__liveLinks ?? []);
    const deletes = await page.evaluate(() => window.__liveDeletes ?? []);
    const before = links.filter(({ at }) => at < from);
    const known = new Set(before.flatMap(({ defines }) => defines));
    return {
      network: network.filter(inside).map(rel),
      applied: seen.applied.filter(inside).map(rel),
      feed: seen.feed.filter(inside).map(rel),
      long: seen.long.filter(inside).map(rel),
      linkedBefore: Object.entries(
        before.reduce((count, { name }) => ({ ...count, [name]: (count[name] ?? 0) + 1 }), {}),
      )
        .map(([name, n]) => `${name}×${n}`)
        .join(' '),
      lastBefore: before
        .slice(-4)
        .map(({ at, name }) => `${Math.round(at - from)}:${name.slice(0, 12)}`),
      deleted: deletes.filter(({ at }) => at >= from - 60_000 && at <= to).map(rel),
      linked: links
        .filter(inside)
        .map(({ defines, ...link }) =>
          rel({ ...link, fresh: defines.filter((d) => !known.has(d)) }),
        ),
    };
  };
}

const DEPTH = 5;

async function hotStacks({ nodes, samples, timeDeltas }, top, sourceOf) {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const parent = new Map();
  for (const node of nodes) for (const child of node.children ?? []) parent.set(child, node.id);
  const self = new Map();
  samples.forEach((id, i) => self.set(id, (self.get(id) ?? 0) + (timeDeltas[i + 1] ?? 0) / 1000));
  const totals = new Map();
  for (const [id, ms] of self) {
    if (byId.get(id).callFrame.functionName === '(idle)') continue;
    const frames = [];
    for (let at = id; at !== undefined && frames.length < DEPTH; at = parent.get(at))
      frames.push(byId.get(at).callFrame);
    const key = JSON.stringify(frames);
    totals.set(key, (totals.get(key) ?? 0) + ms);
  }
  const sources = new Map();
  const frameText = async ({ functionName, url, lineNumber, columnNumber }) => {
    if (!url) return functionName || '(anonymous)';
    if (!sources.has(url))
      sources.set(
        url,
        sourceOf(url).catch(() => ''),
      );
    const text = (await sources.get(url)).split('\n')[lineNumber] ?? '';
    const file = url.split('/').pop();
    return `${functionName || '(anonymous)'}@${file}:${lineNumber + 1}:${columnNumber + 1} «${text.slice(columnNumber, columnNumber + 50)}»`;
  };
  const hottest = [...totals].sort((a, b) => b[1] - a[1]).slice(0, top);
  return Promise.all(
    hottest.map(async ([key, ms]) => {
      const frames = await Promise.all(JSON.parse(key).map(frameText));
      return `${Math.round(ms)} ms ${frames.join(' < ')}`;
    }),
  );
}

export async function cpuProfile(page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Profiler.enable');
  await cdp.send('Profiler.setSamplingInterval', { interval: 2000 });
  await cdp.send('Profiler.start');
  return async (sourceOf, top = 5) => {
    const { profile } = await cdp.send('Profiler.stop');
    await cdp.detach();
    return hotStacks(profile, top, sourceOf);
  };
}
