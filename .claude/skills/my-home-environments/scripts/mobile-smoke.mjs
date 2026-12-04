import { readFileSync } from 'node:fs';
import { answeredInfrastructure } from './infrastructure.mjs';
import { siteBase } from './site-base.mjs';
import { recordCheck, selectParts, stopwatch } from './parts.mjs';
import { loadingScreenGone, missedTouches, SCENE } from './scene.mjs';
import { TIMEOUT } from './timeouts.mjs';
import {
  chunkLoaded,
  drawnDuring,
  watchDuring,
  figureCondition,
  holding,
  reacted,
  saved as placementsSaved,
  settled as viewSettled,
  sheetAt,
  until,
} from './waits.mjs';
import { addSiteScript, launch } from './browser.mjs';

const token = process.env.SITE_TOKEN ?? '';
const redact = (text) => {
  let out = String(text).replace(/eyJ[\w-]+\.[\w-]+\.[\w-]+/g, '[redacted-jwt]');
  if (token.length >= 8) out = out.split(token).join('[redacted]');
  return out;
};

const failures = [];
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok   ' : 'FAIL '} ${name}${detail ? `: ${detail}` : ''}`);
  recordCheck(name, ok);
  if (!ok) failures.push(name);
};

const PORTRAIT = { width: 390, height: 844 };
const LANDSCAPE = { width: 844, height: 390 };
const TOUCH = 44;
const REFERENCE_TIME = new Date('2026-06-15T11:00:00Z');

const IDLE_MS = 2000;
const QUIET_MS = 1500;

const comes = (wait) =>
  wait.then(
    () => true,
    () => false,
  );
const settledIn = (page, tier) => comes(viewSettled(page, { tier }));
const framesAfter = (page, frames, what) =>
  until(page, what, (n) => (window.__myHomePerf?.().frames ?? 0) > n, frames, {
    timeout: TIMEOUT.REACTS,
  }).catch((error) => console.log(`      (${error.message})`));
const drawsAfter = (page, draws, what) =>
  until(page, what, (n) => window.__draws > n, draws, { timeout: TIMEOUT.REACTS }).catch((error) =>
    console.log(`      (${error.message})`),
  );
const idleDraws = (page) => drawnDuring(page, IDLE_MS, () => window.__draws);
const DRAW_CALLS = { phone: [250, 350], desktop: [350, 500] };
const LAMPS = { phone: [6, 1], desktop: [12, 5] };
const QUALITIES = ['fast', 'auto', 'beautiful'];
const DEVICES = ['phone', 'desktop'];
const PARTS = [
  'layout',
  ...DEVICES.flatMap((device) => [
    `frames-${device}`,
    `textures-${device}`,
    `views-${device}`,
    `signed-out-${device}`,
  ]),
];
const PROBE = '/api/whoami';

function traceStates() {
  window.__stateLog = [];
  new MutationObserver((changes) => {
    for (const change of changes)
      if (change.target === document.documentElement)
        window.__stateLog.push({
          t: Math.round(performance.now()),
          name: change.attributeName.slice('data-app-'.length),
          value: document.documentElement.getAttribute(change.attributeName),
        });
  }).observe(document, {
    subtree: true,
    attributes: true,
    attributeFilter: ['data-app-view', 'data-app-tier'],
  });
}

function countDraws() {
  window.__draws = 0;
  window.__drawAt = [];
  for (const name of [
    'drawElements',
    'drawArrays',
    'drawElementsInstanced',
    'drawArraysInstanced',
  ]) {
    const original = WebGL2RenderingContext.prototype[name];
    WebGL2RenderingContext.prototype[name] = function (...args) {
      window.__draws++;
      const now = performance.now();
      if (now - (window.__drawAt.at(-1) ?? -Infinity) > 4) window.__drawAt.push(now);
      return original.apply(this, args);
    };
  }
}

async function frameChecks(browser, { device, base, host, homeId }) {
  const phone = device === 'phone';
  const context = await browser.newContext(
    phone
      ? { viewport: PORTRAIT, hasTouch: true, isMobile: true, deviceScaleFactor: 2, ...CLIPBOARD }
      : { viewport: { width: 1440, height: 900 }, ...CLIPBOARD },
  );
  await addSiteScript(context, countDraws);
  await context.route('**/*', (route) => {
    const request = route.request();
    if (new URL(request.url()).host !== host) return route.continue();
    if (answeredInfrastructure(route, host)) return;
    if (!['GET', 'HEAD'].includes(request.method())) return route.abort();
    return route.continue({ headers: { ...request.headers(), authorization: `Bearer ${token}` } });
  });
  const page = await context.newPage();
  await page.clock.setFixedTime(REFERENCE_TIME);
  const draws = () => page.evaluate(() => window.__draws);
  const perf = () => page.evaluate(() => window.__myHomePerf?.());
  const settled = (tier) => settledIn(page, tier);
  const nudge = async () => {
    const frames = (await perf())?.frames ?? 0;
    const canvas = await page.locator(SCENE).first().boundingBox();
    const x = canvas.x + canvas.width / 2;
    const y = canvas.y + canvas.height * 0.4;
    if (phone) {
      const finger = await context.newCDPSession(page);
      const touch = (type, dx = 0) =>
        finger.send('Input.dispatchTouchEvent', {
          type,
          touchPoints: type === 'touchEnd' ? [] : [{ x: Math.round(x + dx), y: Math.round(y) }],
        });
      await touch('touchStart');
      for (let step = 1; step <= 4; step++) await touch('touchMove', step * 10);
      await touch('touchEnd');
    } else {
      await page.mouse.move(x, y);
      await page.mouse.wheel(0, 120);
    }
    await framesAfter(page, frames, 'a frame drawn for the input');
  };
  const lap = stopwatch();
  let timing = '';
  try {
    for (const quality of QUALITIES) {
      if (timing) lap(timing);
      timing = `frames-${device}/${quality}`;
      const query = new URLSearchParams({ quality, perf: '1', hints: 'off', stepdown: 'off' });
      if (homeId) query.set('home', homeId);
      await page.goto(new URL(`/?${query}`, base).href, {
        waitUntil: 'networkidle',
        timeout: TIMEOUT.PAGE,
      });
      await page.waitForSelector(SCENE, { timeout: TIMEOUT.APPEARS });
      await until(page, 'the perf readout', () => window.__myHomePerf !== undefined, null).catch(
        (error) => console.log(`      (${error.message})`),
      );
      if (quality === QUALITIES[0])
        check(
          `on a ${device}: the loading screen goes once the view is in`,
          await loadingScreenGone(page, 240_000).then(
            () => true,
            () => false,
          ),
        );
      if ((await page.locator(SCENE).first().getAttribute('data-frame')) === null) {
        console.log(`skip  the frame loop on a ${device}: a build before #110 (no data-frame)`);
        return;
      }
      const where = `on a ${device}, quality ${quality}`;
      const tiers = (await perf())?.beautifulReady !== undefined;
      const atRest = tiers && quality !== 'fast' ? 'beautiful' : 'fast';
      check(`${where}: the view settles in the ${atRest} tier`, await settled(atRest));
      const idle = await idleDraws(page);
      const data = await perf();
      check(`${where}: nothing is drawn while idle`, idle === 0, `${idle} draw calls in 2 s`);
      check(
        `${where}: the setting is read from the URL and the ${atRest} tier is on screen`,
        data?.setting === quality &&
          data?.tier === atRest &&
          (await page.locator(SCENE).first().getAttribute('data-tier')) === atRest,
        `setting ${data?.setting}, tier ${data?.tier}`,
      );
      if (tiers) {
        check(
          `${where}: ${quality === 'auto' ? 'the frame at rest is the refined one' : 'no frame is a refined one'}`,
          quality === 'auto' ? data.refinedFrames >= 1 : data.refinedFrames === 0,
          `${data.refinedFrames} refined frames, the last in ${Math.round(data.refinedFrameMs ?? 0)} ms`,
        );
        check(`${where}: the viewer has not stepped down`, data.steppedDown === undefined);
        await nudge();
        check(`${where}: the view settles again after input`, await settled(atRest));
        const after = await perf();
        const more = after.frames - data.frames;
        const refined = after.refinedFrames - data.refinedFrames;
        check(
          `${where}: input draws ${quality === 'auto' ? 'fast frames and exactly one refined frame' : `${atRest} frames`}`,
          quality === 'auto' ? refined === 1 && more >= 2 : refined === 0 && more >= 1,
          `${more} frames, ${refined} refined`,
        );
        check(`${where}: and nothing is drawn while it rests`, (await idleDraws(page)) === 0);
        check(
          `${where}: no shader was compiled by those frames`,
          after.compiles === data.compiles && after.programs === data.programs,
          `${data.programs} programs (${data.compiles} compiled), then ${after.programs} (${after.compiles})`,
        );
        if (quality === 'beautiful') await tierSwitch(page, { device, where, perf, settled });
      }
      if (data?.lampChanges === undefined) {
        console.log(`skip  the lamps ${where}: a build before #111 (no lamp pool)`);
      } else {
        const [pool, shadows] = LAMPS[device];
        check(
          `${where}: lamps are lit, at most ${pool}`,
          data.litLamps > 0 && data.litLamps <= pool,
          `${data.litLamps} lit`,
        );
        check(
          `${where}: ${shadows} light${shadows === 1 ? ' casts a shadow, the sun' : 's cast shadows'}`,
          data.shadowLights === shadows,
          `${data.shadowLights} lights with shadows`,
        );
      }
      if (quality !== QUALITIES[0]) continue;

      const [first, whole] = DRAW_CALLS[device];
      await nudge();
      const moving = await perf();
      check(
        `${where}: a moving frame of the first view is within ${first} draw calls`,
        moving.frames > data.frames && moving.drawCalls > 0 && moving.drawCalls <= first,
        `${moving.drawCalls} draw calls, ${moving.triangles} triangles`,
      );
      await settled();
      const levelChip = page.getByRole('button', { name: /^Level: / });
      const roof = page
        .getByRole('radiogroup', { name: 'Show up to level' })
        .getByRole('radio', { name: 'Roof' });
      if (phone) {
        await levelChip.tap();
        await roof.tap();
        await levelChip.tap();
      } else {
        await levelChip.click();
        await roof.click();
        await levelChip.click();
      }
      await settled();
      await nudge();
      const house = await perf();
      check(
        `${where}: a moving frame of the whole house is within ${whole} draw calls`,
        house.drawCalls > moving.drawCalls && house.drawCalls <= whole,
        `${house.drawCalls} draw calls, ${house.triangles} triangles`,
      );
      check(
        `${where}: no frame compiled a shader after the warm-up`,
        house.compiles === data.compiles,
        `${data.compiles} programs compiled at the start, ${house.compiles} now`,
      );
      check(`${where}: and the view settles again`, await settled());
      check(`${where}: nothing is drawn afterwards`, (await idleDraws(page)) === 0);
      await copyReadout(page, { device, where, draws, perf });
    }
    lap(timing);
    await lampWalk(page, { device, base, homeId, perf, settled });
    lap(`frames-${device}/lamp-walk`);
  } finally {
    await context.close();
  }
}

const CLIPBOARD = { permissions: ['clipboard-read', 'clipboard-write'] };

async function copyReadout(page, { device, where, draws, perf }) {
  const copy = page.locator('.perf-readout').getByRole('button', { name: 'Copy' });
  if ((await copy.count()) === 0) {
    console.log(`skip  ${where}: copying the readout: a build before #123 (no Copy button)`);
    return;
  }
  await settledIn(page);
  await until(
    page,
    'the readout to count no frame in its last 3 s',
    () => window.__myHomePerf?.().recentFrames === 0,
    undefined,
    { timeout: TIMEOUT.REACTS },
  ).catch((error) => console.log(`      (${error.message})`));
  const before = { draws: await draws(), frames: (await perf()).frames };
  await (device === 'phone' ? copy.tap() : copy.click());
  await page
    .locator('.perf-readout')
    .getByRole('button', { name: 'Copied' })
    .waitFor({ timeout: TIMEOUT.REACTS })
    .catch(() => {});
  const copied = await page
    .locator('.perf-readout')
    .getByRole('button', { name: 'Copied' })
    .count();
  const text = await page.evaluate(() => navigator.clipboard.readText()).catch(() => '');
  const lines = text.trimEnd().split('\n');
  const row = (name) => lines.find((line) => line.startsWith(`| ${name} |`)) ?? '';
  check(
    `${where}: Copy puts the readout on the clipboard as a markdown table and says so`,
    copied === 1 &&
      lines[0] === `| \`?perf=1\` | Measured | Budget (${device}) |` &&
      lines[1] === '| --- | --- | --- |' &&
      lines.length === (row('Texture files') ? 25 : 24) &&
      lines.every((line) => line.startsWith('| ') && line.endsWith(' |')),
    `${lines.length} lines, "${lines[0] ?? ''}"`,
  );
  check(
    `${where}: the copy names the commit, the mode, the viewport and the browser`,
    /^\| Commit \| [0-9a-f]{7} \|/.test(row('Commit')) &&
      /^\| Mode \| orbit, /.test(row('Mode')) &&
      /^\| Viewport \| \d+×\d+, device pixel ratio [\d.]+ \|/.test(row('Viewport')) &&
      /^\| Browser \| Chrome \d+/.test(row('Browser')) &&
      /^\| Time \| \d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ \|/.test(row('Time')),
    [row('Commit'), row('Mode'), row('Viewport'), row('Browser')].join(' '),
  );
  const [first, whole] = DRAW_CALLS[device];
  check(
    `${where}: the copy holds the measured values against this device's budgets`,
    row('Draw calls, last frame').endsWith(`| ≤ ${first} first view, ≤ ${whole} whole house |`) &&
      row('Frame, median').endsWith(`| ≤ ${device === 'phone' ? 33 : 17} ms |`),
    row('Draw calls, last frame'),
  );
  await drawnDuring(page, QUIET_MS, () => window.__draws);
  const after = { draws: await draws(), frames: (await perf()).frames };
  check(
    `${where}: copying draws no frame, and the copied idle count is 0`,
    after.draws === before.draws &&
      after.frames === before.frames &&
      row('Draw calls, last 3 s').startsWith('| Draw calls, last 3 s | 0 (0 frames) |'),
    `${after.draws - before.draws} draw calls, ${after.frames - before.frames} frames; ${row('Draw calls, last 3 s')}`,
  );
  console.log(`the readout copied ${where}:\n${text}`);
}

async function openPhonePanel(page, name) {
  await page.getByRole('button', { name: 'Tools', exact: true }).tap();
  await page.getByRole('region', { name: 'Tools' }).getByRole('button', { name }).tap();
}

async function tierSwitch(page, { device, where, perf, settled }) {
  const phone = device === 'phone';
  if (phone) {
    await openPhonePanel(page, 'View controls');
    await sheetAt(page, 'half').catch((error) => console.log(`      (${error.message})`));
  } else {
    const button = page.getByRole('button', { name: 'Views', exact: true });
    if ((await button.count()) > 0 && (await button.getAttribute('aria-pressed')) !== 'true') {
      await button.click();
    }
  }
  const group = page.getByRole('group', { name: 'Quality' });
  await group.waitFor({ timeout: TIMEOUT.REACTS }).catch(() => {});
  const choose = async (name) => {
    const radio = group.getByLabel(name, { exact: true });
    await radio.scrollIntoViewIfNeeded();
    await (phone ? radio.tap() : radio.check());
  };
  const [fast, beautiful] = phone ? ['Fast', 'Always beautiful'] : ['Fast', 'Beautiful'];
  const start = await perf();
  const seen = [];
  for (const [name, tier] of [
    [fast, 'fast'],
    [beautiful, 'beautiful'],
    [fast, 'fast'],
  ]) {
    await choose(name);
    seen.push((await settled(tier)) ? tier : `not ${tier}`);
  }
  const end = await perf();
  check(
    `${where}: the Quality control switches fast → beautiful → fast`,
    seen.join(' → ') === 'fast → beautiful → fast' && end.frames > start.frames,
    seen.join(' → '),
  );
  check(
    `${where}: the tier switches compiled no shader`,
    end.compiles === start.compiles && end.programs === start.programs,
    `${start.programs} programs (${start.compiles} compiled) before, ${end.programs} (${end.compiles}) after`,
  );
}

async function lampWalk(page, { device, base, homeId, perf, settled }) {
  const query = new URLSearchParams({ walk: 'first', perf: '1', hints: 'off', quality: 'fast' });
  if (homeId) query.set('home', homeId);
  await page.goto(new URL(`/?${query}`, base).href, {
    waitUntil: 'networkidle',
    timeout: TIMEOUT.PAGE,
  });
  await page.waitForSelector(SCENE, { timeout: TIMEOUT.APPEARS });
  const where = `on a ${device}, walking`;
  check(`${where}: the view settles`, await settled());
  const start = await perf();
  if (start?.lampChanges === undefined) {
    console.log(`skip  the lamps ${where}: a build before #111 (no lamp pool)`);
    return;
  }
  const [pool, shadows] = LAMPS[device];
  for (const [key, metres] of [
    ['w', 6],
    ['a', 1.35],
    ['w', 6],
    ['a', 1.35],
    ['w', 6],
    ['a', 1.35],
    ['w', 9],
    ['a', 1.35],
    ['w', 9],
  ]) {
    await holding(
      page,
      key,
      `the figure to walk ${metres} m, to stand against a wall, or the lamps to change`,
      figureCondition(
        (f, [far, lamps, quietMs], state) => {
          const now = performance.now();
          if (state.at === undefined) {
            state.at = [f.x, f.z];
            state.walked = 0;
            state.since = now;
          }
          const step = Math.hypot(f.x - state.at[0], f.z - state.at[1]);
          if (step >= 0.01) {
            state.walked += step;
            state.at = [f.x, f.z];
            state.since = now;
          }
          return (
            state.walked >= far ||
            (window.__myHomePerf?.().lampChanges ?? 0) > lamps ||
            now - state.since >= quietMs
          );
        },
        [metres, start.lampChanges, QUIET_MS],
      ),
      undefined,
      { timeout: TIMEOUT.SETTLE },
    ).catch((error) => console.log(`      (${error.message})`));
    if ((await perf()).lampChanges > start.lampChanges) break;
  }
  check(`${where}: the view settles after the walk`, await settled());
  const now = await perf();
  check(`${where}: frames were drawn`, now.frames > start.frames, `${now.frames - start.frames}`);
  if (device === 'phone')
    check(
      `${where}: the pool moved to other lamps`,
      now.lampChanges > start.lampChanges,
      `${now.lampChanges - start.lampChanges} lights reassigned`,
    );
  check(
    `${where}: no shader was compiled by the walk or a lamp reassignment`,
    now.compiles === start.compiles && now.programs === start.programs,
    `${start.programs} programs (${start.compiles} compiled) before, ${now.programs} (${now.compiles}) after`,
  );
  check(
    `${where}: at most ${pool} lamps are lit and ${shadows} light${shadows === 1 ? ' casts a shadow' : 's cast shadows'}`,
    now.litLamps <= pool && now.shadowLights === shadows,
    `${now.litLamps} lit, ${now.shadowLights} with shadows`,
  );
}

async function textureChecks(browser, { device, base, host, homeId }) {
  const phone = device === 'phone';
  const where = `on a ${device}`;
  const context = await browser.newContext(
    phone
      ? { viewport: PORTRAIT, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }
      : { viewport: { width: 1440, height: 900 } },
  );
  const requested = [];
  let release;
  const held = new Promise((resolve) => (release = resolve));
  const texturePath = (pathname) => /-(?:512|1024)(?:-[^/]*)?\.webp$/.test(pathname);
  const isTexture = (request) =>
    texturePath(new URL(request.url()).pathname) &&
    ['fetch', 'image'].includes(request.resourceType());
  await context.route('**/*', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.host !== host) return route.continue();
    if (answeredInfrastructure(route, host)) return;
    if (!['GET', 'HEAD'].includes(request.method())) return route.abort();
    if (isTexture(request)) {
      requested.push(url.pathname);
      await held;
    }
    return route.continue({ headers: { ...request.headers(), authorization: `Bearer ${token}` } });
  });
  const page = await context.newPage();
  const perf = () => page.evaluate(() => window.__myHomePerf?.());
  try {
    const query = new URLSearchParams({
      quality: 'fast',
      perf: '1',
      hints: 'off',
      stepdown: 'off',
    });
    if (homeId) query.set('home', homeId);
    const firstTexture = page
      .waitForEvent('request', { predicate: isTexture, timeout: TIMEOUT.SETTLE })
      .catch(() => undefined);
    await page.goto(new URL(`/?${query}`, base).href, { waitUntil: 'load', timeout: TIMEOUT.PAGE });
    await page.waitForSelector(SCENE, { timeout: TIMEOUT.APPEARS });
    const drawn = await page
      .waitForFunction(() => (window.__myHomePerf?.().frames ?? 0) >= 1, null, {
        timeout: TIMEOUT.SETTLE,
      })
      .then(
        () => true,
        () => false,
      );
    await firstTexture;
    await reacted(page);
    const before = await perf();
    if (before?.textureFiles === undefined) {
      console.log(`skip  finish textures ${where}: a build before #112 (no texture files)`);
      return;
    }
    check(`${where}: the first frames are drawn before any texture has arrived`, drawn);
    check(
      `${where}: textures are asked for, and none has arrived yet`,
      requested.length > 0 && before.textureFiles === 0,
      `${requested.length} requested, ${before.textureFiles} loaded`,
    );
    check(
      `${where}: the view has not settled while textures are on their way`,
      (await page.locator(SCENE).first().getAttribute('data-frame')) === 'moving',
    );
    release();
    const settled = await settledIn(page);
    const after = await perf();
    check(`${where}: the view settles once the textures are here`, settled);
    check(
      `${where}: every texture asked for arrived`,
      after.textureFiles === requested.length && after.textureFailures === 0,
      `${after.textureFiles} of ${requested.length} loaded, ${after.textureFailures} failed`,
    );
    check(
      `${where}: the arrival of the textures compiled no shader`,
      after.compiles === before.compiles && after.programs === before.programs,
      `${before.programs} programs (${before.compiles} compiled) with placeholders, ${after.programs} (${after.compiles}) with textures`,
    );
    const [size, other] = phone ? ['512', '1024'] : ['1024', '512'];
    const sizeOf = (file) => /-(512|1024)[-.]/.exec(file)?.[1];
    check(
      `${where}: one size of each texture set is asked for (${size} px), never the other`,
      requested.every((file) => sizeOf(file) === size) &&
        !requested.some((file) => sizeOf(file) === other) &&
        new Set(requested).size === requested.length,
      requested.filter((file) => sizeOf(file) !== size).join(', '),
    );
    check(
      `${where}: a roughness map is asked for only on a desktop`,
      requested.some((file) => file.includes('roughness')) === !phone,
    );
  } finally {
    release();
    await context.close();
  }
}

function pngSize(file) {
  const bytes = readFileSync(file);
  const isPng = bytes.subarray(1, 4).toString('latin1') === 'PNG';
  return isPng ? { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) } : undefined;
}

const NO_RENDER = 'This browser cannot make path-traced renders';

async function renderChecks(page, { device, where, views, renderChunk }) {
  const button = views.getByRole('button', { name: 'Render', exact: true });
  if (device === 'phone') {
    check(`${where}: "Render" is not offered`, (await button.count()) === 0);
    check(
      `${where}: render mode's chunk is never asked for`,
      renderChunk.length === 0,
      renderChunk[0] ?? '',
    );
    return;
  }
  check(`${where}: "Render" is in the Views control`, (await button.count()) === 1);
  if ((await button.count()) !== 1) return;
  check(
    `${where}: render mode's chunk is not asked for before "Render" is pressed`,
    renderChunk.length === 0,
    renderChunk[0] ?? '',
  );
  const before = await page.locator(SCENE).first().getAttribute('data-tier');
  const view = new URL(page.url()).searchParams.get('view');
  await button.scrollIntoViewIfNeeded();
  await button.click();
  const outcome = await Promise.race([
    page
      .getByText(NO_RENDER, { exact: true })
      .waitFor({ timeout: TIMEOUT.APPEARS })
      .then(() => 'sentence'),
    page
      .locator('.render-still')
      .waitFor({ timeout: TIMEOUT.APPEARS })
      .then(() => 'still'),
  ]).catch(() => 'nothing');
  if (outcome === 'still') {
    check(`${where}: "Render" opens the still`, renderChunk.length > 0);
    await page.locator('.render-still').getByRole('button', { name: 'Close', exact: true }).click();
    check(
      `${where}: "Close" ends render mode`,
      (await page.locator('.render-still').count()) === 0,
    );
    return;
  }
  check(
    `${where}: a browser without a graphics card for WebGPU gets the sentence`,
    outcome === 'sentence',
    outcome,
  );
  check(
    `${where}: nothing of render mode is downloaded for it`,
    renderChunk.length === 0,
    renderChunk[0] ?? '',
  );
  const after = await page.locator(SCENE).first().getAttribute('data-tier');
  check(
    `${where}: it keeps its tier and its view`,
    after === before &&
      new URL(page.url()).searchParams.get('view') === view &&
      (await button.getAttribute('aria-pressed')) === 'false',
    `tier ${before} then ${after}, view ${view}`,
  );
}

async function viewChecks(browser, { device, base, host, homeId }) {
  const phone = device === 'phone';
  const context = await browser.newContext(
    phone
      ? { viewport: PORTRAIT, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }
      : { viewport: { width: 1440, height: 900 } },
  );
  await context.route('**/*', (route) => {
    const request = route.request();
    if (new URL(request.url()).host !== host) return route.continue();
    if (answeredInfrastructure(route, host)) return;
    if (!['GET', 'HEAD'].includes(request.method())) return route.abort();
    return route.continue({ headers: { ...request.headers(), authorization: `Bearer ${token}` } });
  });
  const lap = stopwatch();
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  const renderChunk = [];
  page.on('request', (request) => {
    if (
      /\/assets\/(render-(path|denoise)-[\w-]+\.js|oidn-[\w-]+\.tza)$/.test(
        new URL(request.url()).pathname,
      )
    )
      renderChunk.push(request.url());
  });
  const perf = () => page.evaluate(() => window.__myHomePerf?.());
  const settled = (tier) => settledIn(page, tier);
  const open = async (view) => {
    const query = new URLSearchParams({
      quality: 'fast',
      perf: '1',
      hints: 'off',
      stepdown: 'off',
    });
    query.set('panel', 'view');
    if (homeId) query.set('home', homeId);
    await page.goto(new URL(`/?${query}&${view}`, base).href, {
      waitUntil: 'networkidle',
      timeout: TIMEOUT.PAGE,
    });
    await page.waitForSelector(SCENE, { timeout: TIMEOUT.APPEARS });
  };
  const views = page.getByRole('group', { name: 'Views', exact: true });
  const press = async (name) => {
    const button = views.getByRole('radio', { name, exact: true });
    await button.scrollIntoViewIfNeeded();
    await (phone ? button.tap() : button.click());
  };
  const switchTo = async (name) => {
    const frames = (await perf())?.frames ?? 0;
    await press(name);
    await page
      .waitForFunction((n) => (window.__myHomePerf?.().frames ?? 0) > n, frames, {
        timeout: TIMEOUT.SETTLE,
      })
      .catch(() => undefined);
    return settled('fast');
  };
  const pressed = (name) =>
    views.getByRole('radio', { name, exact: true }).getAttribute('aria-checked');
  const where = `on a ${device}`;
  try {
    await open('view=cutaway');
    await page
      .waitForSelector('.views-control', { timeout: TIMEOUT.APPEARS })
      .catch(() => undefined);
    if ((await page.locator('.views-control').count()) === 0) {
      console.log(`skip  the named views ${where}: a build before #114 (no Views control)`);
      return;
    }
    check(
      `${where}: ?view=cutaway opens the cutaway and settles`,
      (await settled('fast')) && (await pressed('Cutaway')) === 'true',
    );
    check(
      `${where}: the address keeps the view`,
      new URL(page.url()).searchParams.get('view') === 'cutaway',
      page.url().replace(/^[^?]*/, ''),
    );
    check(
      `${where}: a named view shows no room names`,
      (await page.locator('.room-label').count()) === 0,
    );

    const focus = views.getByRole('switch', { name: 'Apartment focus', exact: true });
    if ((await focus.count()) === 0) {
      console.log(`skip  Apartment focus ${where}: a build before the switch`);
    } else {
      const state = async () =>
        `${await focus.getAttribute('aria-checked')} ${new URL(page.url()).searchParams.get('apartment')}`;
      const flip = async () => {
        const frames = (await perf())?.frames ?? 0;
        await focus.scrollIntoViewIfNeeded();
        await focus.focus();
        await page.keyboard.press('Space');
        await page
          .waitForFunction((n) => (window.__myHomePerf?.().frames ?? 0) > n, frames, {
            timeout: TIMEOUT.SETTLE,
          })
          .catch(() => undefined);
        return settled('fast');
      };
      check(
        `${where}: a cutaway link opens with Apartment focus on`,
        (await state()) === 'true on',
        await state(),
      );
      check(
        `${where}: Space switches Apartment focus off: the address says so and the view settles`,
        (await flip()) && (await state()) === 'false off',
        await state(),
      );
      check(
        `${where}: and on again`,
        (await flip()) && (await state()) === 'true on',
        await state(),
      );
    }

    await open('view=eye');
    check(
      `${where}: ?view=eye opens eye level in a room and settles`,
      (await settled('fast')) && (await pressed('Eye level')) === 'true',
    );

    await open('view=cutaway');
    let came = await settled('fast');
    const compiled = [];
    for (const name of ['Free', 'Cutaway', 'Free', 'Cutaway']) {
      came &&= await switchTo(name);
      compiled.push((await perf()).compiles);
    }
    check(
      `${where}: "Free" and "Cutaway" switch the view, and the second round compiles no shader`,
      came && compiled[2] === compiled[1] && compiled[3] === compiled[1],
      `${compiled.join(', ')} compiled (free, cutaway, free, cutaway)`,
    );

    if ((await views.getByRole('radio', { name: 'Section', exact: true }).count()) === 0) {
      console.log(`skip  the section and "Save image" ${where}: a build before the section`);
      return;
    }
    await open('view=section&look=east');
    check(
      `${where}: ?view=section opens the section and settles`,
      (await settled('fast')) && (await pressed('Section')) === 'true',
    );
    const cut = await perf();
    const slider = views.getByRole('slider');
    await slider.scrollIntoViewIfNeeded();
    const at = () => new URL(page.url()).searchParams.get('at');
    const before = await at();
    await slider.focus();
    for (let step = 0; step < 4; step++) await page.keyboard.press('ArrowRight');
    await until(
      page,
      'the address to follow the cut',
      (was) => new URL(window.location.href).searchParams.get('at') !== was,
      before,
      { timeout: TIMEOUT.REACTS },
    ).catch((error) => console.log(`      (${error.message})`));
    const moved = await settled('fast');
    const after = await perf();
    check(
      `${where}: the slider moves the cut, the address follows, and the view settles`,
      moved && (await at()) !== before && after.frames > cut.frames,
      `at ${before} → ${await at()}`,
    );
    check(
      `${where}: moving the cut compiled no shader`,
      after.compiles === cut.compiles,
      `${cut.compiles} compiled before, ${after.compiles} after`,
    );
    const box = await page.locator(SCENE).first().boundingBox();
    const [x, y] = [box.x + box.width / 2, box.y + box.height * 0.4];
    const turn = async () => {
      const before = await perf();
      if (phone) {
        const finger = await context.newCDPSession(page);
        const touch = (type, dx = 0) =>
          finger.send('Input.dispatchTouchEvent', {
            type,
            touchPoints: type === 'touchEnd' ? [] : [{ x: Math.round(x + dx), y: Math.round(y) }],
          });
        await touch('touchStart');
        for (let step = 1; step <= 4; step++) await touch('touchMove', step * 10);
        await touch('touchEnd');
      } else {
        await page.mouse.move(x, y);
        await page.mouse.wheel(0, 120);
      }
      await framesAfter(page, before.frames, 'a frame drawn for the turn');
      const rested = await settled('fast');
      return { rested, before, frame: await perf() };
    };
    let turned = await turn();
    let refits = 0;
    while (turned.frame.shadowMaps > 0 && refits < 3) {
      refits += 1;
      turned = await turn();
    }
    const moving = turned.frame;
    const budget = DRAW_CALLS[device][1];
    check(
      `${where}: a moving frame of the section is within the whole house's draw-call budget`,
      turned.rested &&
        moving.frames > turned.before.frames &&
        moving.shadowMaps === 0 &&
        moving.drawCalls > 0 &&
        moving.drawCalls <= budget,
      `${moving.drawCalls} draw calls, budget ${budget}` +
        (refits > 0 ? `; ${refits} frame(s) that redrew a shadow map not measured` : ''),
    );
    const counts = [];
    let rounds = true;
    for (let round = 0; round < 2; round++) {
      rounds &&= await switchTo('Free');
      counts.push((await perf()).compiles);
      rounds &&= (await switchTo('Section')) && (await pressed('Section')) === 'true';
      counts.push((await perf()).compiles);
    }
    check(`${where}: the section switches off and on again and each settles`, rounds);
    check(
      `${where}: switching the section off and on compiles no shader once both were drawn`,
      counts[2] === counts[1] && counts[3] === counts[1],
      `${after.compiles} compiled with the first cut, then ${counts.join(', ')} (off, on, off, on)`,
    );

    const canvas = page.locator(SCENE).first();
    const css = await canvas.evaluate((c) => {
      const r = c.getBoundingClientRect();
      return { width: r.width, height: r.height };
    });
    const buffer = await canvas.evaluate((c) => ({ width: c.width, height: c.height }));
    const save = views.getByRole('button', { name: 'Save image' });
    await save.scrollIntoViewIfNeeded();
    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: TIMEOUT.RENDER }),
      phone ? save.tap() : save.click(),
    ]);
    const size = pngSize(await download.path());
    const ratio = Math.min(2, 3840 / css.width);
    check(
      `${where}: "Save image" downloads a PNG named after the view`,
      /^my-home-section-\d{8}-\d{4}\.png$/.test(download.suggestedFilename()),
      download.suggestedFilename(),
    );
    check(
      `${where}: the image has twice the canvas size`,
      size?.width === Math.floor(css.width * ratio) &&
        size?.height === Math.floor(css.height * ratio),
      `${size?.width}x${size?.height} for a canvas of ${css.width}x${css.height}`,
    );
    const restored = await canvas.evaluate((c) => ({ width: c.width, height: c.height }));
    check(
      `${where}: after the export the canvas has its own size and the view settles in its tier`,
      restored.width === buffer.width &&
        restored.height === buffer.height &&
        (await settled('fast')),
      `${restored.width}x${restored.height}, before ${buffer.width}x${buffer.height}`,
    );
    lap(`views-${device}/named`);
    await renderChecks(page, { device, where, views, renderChunk });
    lap(`views-${device}/render`);
    check(`${where}: the named views log no page error`, errors.length === 0, errors[0] ?? '');
  } finally {
    await context.close();
  }
}

const NOT_PASSED_ON = new Set([
  'set-cookie',
  'content-encoding',
  'content-length',
  'transfer-encoding',
  'connection',
]);

async function answerWithoutCookies(route, headers) {
  const request = route.request();
  try {
    const answer = await fetch(request.url(), {
      method: request.method(),
      headers,
      redirect: 'manual',
    });
    const kept = {};
    answer.headers.forEach((value, name) => {
      if (!NOT_PASSED_ON.has(name)) kept[name] = value;
    });
    await route.fulfill({
      status: answer.status,
      headers: kept,
      body: Buffer.from(await answer.arrayBuffer()),
    });
  } catch {
    await route.abort();
  }
}

async function signedOutChecks(browser, { device, base, host, homeId }) {
  const phone = device === 'phone';
  const where = `on a ${device}`;
  const context = await browser.newContext(
    phone
      ? { viewport: PORTRAIT, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }
      : { viewport: { width: 1440, height: 900 } },
  );
  let tokenFor = 'all';
  let asked = [];
  const blocked = [];
  const unsigned = new WeakSet();
  let answers = [];
  const answered = (request, how) =>
    unsigned.has(request) && answers.push(`${new URL(request.url()).pathname} ${how}`);
  context.on('response', (response) => answered(response.request(), response.status()));
  context.on('requestfailed', (request) =>
    answered(request, request.failure()?.errorText ?? 'failed'),
  );
  await context.route('**/*', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.host !== host) return route.continue();
    if (answeredInfrastructure(route, host)) return;
    if (!['GET', 'HEAD'].includes(request.method())) {
      blocked.push(`${request.method()} ${url.pathname}`);
      return route.abort();
    }
    const behind = url.pathname.startsWith('/api/') || url.pathname === '/manifest.webmanifest';
    const signed = tokenFor === 'all' || (tokenFor === 'page' && !behind);
    if (!signed) {
      asked.push(url.pathname);
      unsigned.add(request);
    }
    const headers = { ...request.headers() };
    delete headers.authorization;
    if (signed) headers.authorization = `Bearer ${token}`;
    return answerWithoutCookies(route, headers);
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console: ${message.text()}`);
  });
  const cdp = await context.newCDPSession(page);
  const manifestUrl = async () => (await cdp.send('Page.getAppManifest')).url ?? '';
  const session = (name) =>
    until(
      page,
      `the session ${name}`,
      (wanted) => document.documentElement.getAttribute('data-app-session') === wanted,
      name,
      { timeout: TIMEOUT.REACTS },
    ).then(
      () => true,
      (error) => (console.log(`      (${error.message})`), false),
    );
  const notice = page.getByRole('alert', { name: 'Signed out' });
  const showAgain = (state) =>
    page.evaluate((hidden) => {
      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        get: () => (hidden ? 'hidden' : 'visible'),
      });
      document.dispatchEvent(new Event('visibilitychange'));
    }, state === 'hidden');
  const query = new URLSearchParams({ quality: 'fast', hints: 'off' });
  if (homeId) query.set('home', homeId);
  const open = async () => {
    await page.goto(new URL(`/?${query}`, base).href, {
      waitUntil: 'networkidle',
      timeout: TIMEOUT.PAGE,
    });
    if (new URL(page.url()).host !== host)
      throw new Error('ended on another host (login redirect?)');
  };
  try {
    tokenFor = 'page';
    await open();
    check(
      `${where}: a page whose sign-in expired before the api answered says it is signed out`,
      (await session('signed-out')) && (await notice.isVisible()),
    );
    check(
      `${where}: and offers to sign in again`,
      await notice.getByRole('button', { name: 'Sign in again' }).isVisible(),
    );
    check(`${where}: and links no manifest`, (await manifestUrl()) === '');
    check(
      `${where}: and asked the api only until it knew`,
      asked.filter((path) => path.startsWith('/api/')).length <= 4,
      asked.join(', '),
    );

    tokenFor = 'all';
    asked = [];
    await open();
    await page.waitForSelector(SCENE, { timeout: TIMEOUT.APPEARS });
    await loadingScreenGone(page, TIMEOUT.PAGE);
    await settledIn(page, 'fast');
    check(
      `${where}: signed in, there is no sign-in notice`,
      (await session('signed-in')) && (await notice.count()) === 0,
    );
    const viewsButton = page.getByRole('button', { name: 'Views', exact: true });
    const resetButton = page.getByRole('button', { name: /Reset view/ });
    check(`${where}: "Views" is visible`, await viewsButton.isVisible());
    check(`${where}: "Reset view" is visible`, await resetButton.isVisible());
    check(
      `${where}: the manifest is linked for the browser to install`,
      (await manifestUrl()).endsWith('/manifest.webmanifest'),
    );

    tokenFor = 'none';
    answers = [];
    await showAgain('hidden');
    check(
      `${where}: a hidden page links no manifest (the sign-in may expire meanwhile)`,
      (await manifestUrl()) === '',
    );
    await showAgain('visible');
    check(
      `${where}: shown again after the sign-in expired, the page says it is signed out`,
      (await session('signed-out')) && (await notice.isVisible()),
      `without a sign-in the page was answered: ${answers.join(', ') || 'nothing yet'}`,
    );
    const signedInAnyway = answers.filter((answer) => / 2\d\d$/.test(answer));
    check(
      `${where}: no request without a sign-in was answered as signed in (the edge's cookie plays no part)`,
      signedInAnyway.length === 0 && (await context.cookies()).length === 0,
      signedInAnyway.join(', '),
    );
    check(`${where}: and the browser finds no manifest to fetch`, (await manifestUrl()) === '');
    const signedOutFor = () =>
      watchDuring(page, IDLE_MS, () => document.documentElement.getAttribute('data-app-session'));
    asked = [];
    const quiet = await signedOutFor();
    const probed = page
      .waitForRequest((request) => new URL(request.url()).pathname === PROBE, {
        timeout: TIMEOUT.REACTS,
      })
      .then(
        () => true,
        () => false,
      );
    await showAgain('hidden');
    await showAgain('visible');
    const asks = await probed;
    const after = await signedOutFor();
    check(
      `${where}: signed out, it stays so and asks nothing but whether the sign-in is back`,
      asks &&
        [quiet, after].every((w) => w.changes === 0 && w.last === 'signed-out') &&
        asked.length > 0 &&
        asked.every((path) => path === PROBE),
      asked.join(', '),
    );

    tokenFor = 'all';
    await showAgain('hidden');
    await showAgain('visible');
    check(
      `${where}: signed in again in another tab, it notices on return and drops the notice`,
      (await session('signed-in')) && (await notice.count()) === 0,
    );
    check(
      `${where}: and links the manifest again`,
      (await manifestUrl()).endsWith('/manifest.webmanifest'),
    );
    check(
      `${where}: no console or page errors while signed out (no blocked redirect to the sign-on)`,
      errors.length === 0,
      errors.slice(0, 5).map(redact).join(' | '),
    );
    check(`${where}: nothing was written`, blocked.length === 0, blocked.join(', '));
  } finally {
    await context.close();
  }
}

const overlap = (a, b) =>
  a.x < b.x + b.width - 1 &&
  b.x < a.x + a.width - 1 &&
  a.y < b.y + b.height - 1 &&
  b.y < a.y + a.height - 1;

async function smoke(out, homeId) {
  const base = siteBase();
  const host = new URL(base).host;
  const browser = await launch();
  let page;
  const blocked = [];
  const fake = new Map();
  let answered = 0;
  const now = () => new Date().toISOString();
  const active = () => [...fake.values()].filter((p) => p.removedAt === null);
  const target = homeId ? `/?home=${encodeURIComponent(homeId)}` : '/';
  const lap = stopwatch();
  const parts = selectParts('mobile', PARTS);
  const deviceChecks = async () => {
    for (const device of DEVICES) {
      if (parts.has(`frames-${device}`)) {
        await frameChecks(browser, { device, base, host, homeId });
        lap(`frames-${device}`);
      }
      if (parts.has(`textures-${device}`)) {
        await textureChecks(browser, { device, base, host, homeId });
        lap(`textures-${device}`);
      }
      if (parts.has(`views-${device}`)) {
        await viewChecks(browser, { device, base, host, homeId });
        lap(`views-${device}`);
      }
      if (parts.has(`signed-out-${device}`)) {
        await signedOutChecks(browser, { device, base, host, homeId });
        lap(`signed-out-${device}`);
      }
    }
  };
  try {
    if (process.env.MOBILE_SMOKE_ONLY === 'views') {
      for (const device of ['phone', 'desktop'])
        await viewChecks(browser, { device, base, host, homeId });
      return;
    }
    if (!parts.has('layout')) {
      await deviceChecks();
      return;
    }
    const context = await browser.newContext({
      viewport: PORTRAIT,
      hasTouch: true,
      isMobile: true,
      deviceScaleFactor: 2,
    });
    await addSiteScript(context, traceStates);
    await addSiteScript(context, countDraws);
    await context.route('**/*', async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.host !== host) return route.continue();
      if (answeredInfrastructure(route, host)) return;
      const method = request.method();
      const headers = { ...request.headers(), authorization: `Bearer ${token}` };
      const json = (status, body) =>
        route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
      const placements = /^\/api\/homes\/([^/]+)\/placements(?:\/([^/]+)(\/restore)?)?$/.exec(
        url.pathname,
      );
      if (method === 'GET' || method === 'HEAD') {
        if (!placements || placements[2]) return route.continue({ headers });
        const response = await route.fetch({ headers });
        const body = await response.json();
        return json(response.status(), { items: [...body.items, ...fake.values()] });
      }
      if (placements) {
        answered++;
        const homeId = decodeURIComponent(placements[1]);
        const id = placements[2] && decodeURIComponent(placements[2]);
        const current = id && fake.get(id);
        if (!id && method === 'POST') {
          const body = request.postDataJSON();
          const n = fake.size + 1;
          const created = {
            id: `mobile-smoke-${n}`,
            homeId,
            typeId: body.typeId,
            name: body.name ?? `Mobile smoke · ${n}`,
            levelId: body.levelId,
            roomId: null,
            position: body.position,
            rotationY: body.rotationY ?? 0,
            mounting: body.mounting ?? 'floor',
            elevation: body.elevation ?? 0,
            params: body.params ?? {},
            version: 1,
            createdAt: now(),
            updatedAt: now(),
            removedAt: null,
            purgeAt: null,
          };
          fake.set(created.id, created);
          return json(201, created);
        }
        if (!current) {
          blocked.push(`${method} ${url.pathname}`);
          return route.abort();
        }
        const removed = method === 'DELETE';
        const patch =
          method === 'PATCH'
            ? { ...request.postDataJSON() }
            : { removedAt: removed ? now() : null };
        delete patch.version;
        const next = { ...current, ...patch, version: current.version + 1, updatedAt: now() };
        fake.set(id, next);
        return json(200, next);
      }
      blocked.push(`${method} ${url.pathname}`);
      return route.abort();
    });
    page = await context.newPage();
    await page.clock.setFixedTime(REFERENCE_TIME);
    const errors = [];
    page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(`console: ${message.text()}`);
    });

    await page.goto(new URL(target, base).href, {
      waitUntil: 'networkidle',
      timeout: TIMEOUT.PAGE,
    });
    if (new URL(page.url()).host !== host)
      throw new Error('ended on another host (login redirect?)');
    await page.waitForSelector(SCENE, { timeout: TIMEOUT.APPEARS });
    const sheet = page.locator('.sheet');
    await sheet.waitFor({ state: 'attached', timeout: TIMEOUT.APPEARS });
    await loadingScreenGone(page, TIMEOUT.PAGE);
    const atRest = () => settledIn(page);
    for (const chunk of ['render-views', 'render-beautiful'])
      await chunkLoaded(page, chunk).catch((error) => console.log(`      (${error.message})`));
    await atRest();
    const draws = () => page.evaluate(() => window.__draws);
    const watched = await watchDuring(
      page,
      IDLE_MS,
      `() => {
        const scene = document.querySelector(${JSON.stringify(SCENE)});
        const states = Object.fromEntries(
          [...document.documentElement.attributes]
            .filter(({ name }) => name.startsWith('data-app-'))
            .map(({ name, value }) => [name.slice('data-app-'.length), value]),
        );
        return {
          t: performance.now(),
          draws: window.__draws,
          states,
          scene: scene && [scene.width, scene.height],
        };
      }`,
    );
    const idle = watched.last.draws - watched.first.draws;
    const around = (seen) => JSON.stringify({ states: seen.states, scene: seen.scene });
    const trace = idle
      ? await page.evaluate(
          ([from, to]) => {
            const log = window.__stateLog ?? [];
            const draws = (window.__drawAt ?? []).filter((t) => t >= from && t <= to);
            return {
              window: [Math.round(from), Math.round(to)],
              draws: draws.map((t) => {
                const settled = log
                  .filter((e) => e.name === 'view' && e.value === 'settled' && e.t <= t)
                  .at(-1);
                const moving = log.some(
                  (e) =>
                    e.name === 'view' &&
                    e.value === 'moving' &&
                    e.t >= (settled?.t ?? 0) &&
                    e.t <= t + 50,
                );
                return {
                  at: Math.round(t - from),
                  sinceSettled: settled ? Math.round(t - settled.t) : null,
                  governorSawIt: moving,
                };
              }),
              changes: log
                .filter((e) => e.t >= from - 5000 && e.t <= to)
                .map((e) => ({ ...e, at: e.t - Math.round(from) })),
            };
          },
          [watched.first.t, watched.last.t],
        )
      : undefined;
    check(
      'the 3D view rests when nothing moves',
      idle === 0,
      `${idle} draw calls in 2 s${idle ? `; from ${around(watched.first)} to ${around(watched.last)}; trace ${JSON.stringify(trace)}` : ''}`,
    );

    const box = (selector) => page.locator(selector).first().boundingBox();
    const snap = async () =>
      /sheet-(collapsed|half|full)/.exec(await sheet.getAttribute('class'))?.[1];
    const snapped = (to) =>
      sheetAt(page, to).catch((error) => console.log(`      (${error.message})`));
    const editIs = (on) =>
      page
        .getByRole('switch', { name: 'Edit', exact: true, checked: on })
        .waitFor({ timeout: TIMEOUT.REACTS })
        .catch(() => {});
    const written = async () => {
      await reacted(page);
      await placementsSaved(page).catch((error) => console.log(`      (${error.message})`));
    };
    const finger = await context.newCDPSession(page);
    const touch = (type, x, y) =>
      finger.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: type === 'touchEnd' ? [] : [{ x: Math.round(x), y: Math.round(y) }],
      });

    const hints = page.getByRole('complementary', { name: 'How to use the viewer' });
    check('the first-run hints show', await hints.isVisible());
    const hintScroll = await hints.evaluate((panel) => {
      const copy = panel.querySelector('ul');
      const style = window.getComputedStyle(copy);
      return {
        x: copy.scrollWidth - copy.clientWidth,
        y: copy.scrollHeight - copy.clientHeight,
        panelOverflow: window.getComputedStyle(panel).overflow,
        thumb: style.scrollbarColor,
        width: style.scrollbarWidth,
      };
    });
    check(
      'the phone hints fit their copy and have no empty scroll area',
      hintScroll.x <= 1 && hintScroll.y <= 1 && hintScroll.panelOverflow === 'clip',
      JSON.stringify(hintScroll),
    );
    check(
      'the hints copy uses the shared scrollbar theme when space is limited',
      hintScroll.thumb !== 'auto' && hintScroll.width === 'thin',
      JSON.stringify(hintScroll),
    );
    await hints.getByRole('button', { name: 'Got it' }).tap();
    await hints.waitFor({ state: 'detached', timeout: TIMEOUT.REACTS }).catch(() => {});
    check('"Got it" dismisses the hints', (await hints.count()) === 0);

    const liveClock = { name: 'Scene clock, 13:00, Live', exact: true };
    await page.getByRole('button', { name: 'Tools', exact: true }).tap();
    await page
      .getByRole('region', { name: 'Tools', exact: true })
      .getByRole('button', liveClock)
      .tap();
    const clock = page.getByRole('region', { name: 'Scene clock', exact: true });
    const clockField = clock.getByRole('textbox', { name: 'Scene time in 24-hour format' });
    await clockField.fill('12:00');
    await clockField.press('Enter');
    await until(
      page,
      'the scene clock dial to finish springing open',
      () => {
        const dial = document
          .querySelector('sakuga-scene-clock')
          ?.shadowRoot?.querySelector('.dial');
        return dial !== null && dial !== undefined && !dial.hidden && dial.style.transform === '';
      },
      undefined,
      { timeout: TIMEOUT.REACTS },
    );
    const minuteHand = await clock.getByRole('slider', { name: 'Scene minute' }).boundingBox();
    const clockFace = await box('.scene-clock-face');
    const cx = clockFace.x + clockFace.width / 2;
    const cy = clockFace.y + clockFace.height / 2;
    const radius = cy - minuteHand.y - minuteHand.height / 2;
    await touch('touchStart', cx, cy - radius);
    for (const fraction of [0.25, 0.5, 0.75, 1]) {
      const angle = (fraction * Math.PI) / 2;
      await touch('touchMove', cx + Math.sin(angle) * radius, cy - Math.cos(angle) * radius);
    }
    const shown = (locator, state = 'visible') =>
      locator.waitFor({ state, timeout: TIMEOUT.REACTS }).then(
        () => true,
        () => false,
      );
    const scrubbed = await shown(clock.locator('[aria-label="Scene minute"][aria-valuenow="15"]'));
    await touch('touchMove', cx + radius, cy);
    const held = await watchDuring(page, 150, () =>
      document
        .querySelector('sakuga-scene-clock [aria-label="Scene minute"]')
        ?.getAttribute('aria-valuenow'),
    );
    await touch('touchMove', cx + radius, cy + 1);
    await touch('touchEnd', 0, 0);
    const scrubbedTo = await clockField.inputValue();
    check(
      'the phone clock scrubs fifteen minutes with a quarter-turn',
      scrubbed && scrubbedTo === '12:15',
      scrubbedTo,
    );
    check(
      'a finger held on the dial holds the minute',
      held.changes === 0 && held.last === '15',
      JSON.stringify(held),
    );
    await shown(clock.locator('[aria-label="Scene minute"]:not([data-picked])'));
    const resetButton = clock.getByRole('button', { name: 'Back to live' });
    await page.evaluate(() => {
      const seen = [];
      const began = performance.now();
      const name = (node) =>
        node instanceof window.Element
          ? `${node.localName}${node.className && typeof node.className === 'string' ? `.${node.className.trim().split(/\s+/).join('.')}` : ''}${node.getAttribute('aria-label') ? `[${node.getAttribute('aria-label')}]` : ''}`
          : String(node);
      for (const type of [
        'touchstart',
        'touchend',
        'touchcancel',
        'pointerdown',
        'pointerup',
        'pointercancel',
        'mousedown',
        'mouseup',
        'click',
        'contextmenu',
      ]) {
        document.addEventListener(
          type,
          (event) =>
            seen.push(
              `${type}@${name(event.composedPath()[0])}+${Math.round(performance.now() - began)}`,
            ),
          { capture: true },
        );
        window.addEventListener(type, (event) => {
          if (event.defaultPrevented) seen.push(`${type} prevented`);
        });
      }
      globalThis.__backToLiveEvents = seen;
    });
    const resetPlace = await resetButton.evaluate((button) => {
      const r = button.getBoundingClientRect();
      const [x, y] = [r.x + r.width / 2, r.y + r.height / 2];
      let hit = document.elementFromPoint(x, y);
      while (
        hit?.shadowRoot?.elementFromPoint(x, y) &&
        hit.shadowRoot.elementFromPoint(x, y) !== hit
      )
        hit = hit.shadowRoot.elementFromPoint(x, y);
      return {
        box: [r.x, r.y, r.width, r.height].map(Math.round),
        viewport: [window.innerWidth, window.innerHeight],
        hit: hit ? `${hit.localName}.${String(hit.className)}` : null,
        contains: Boolean(
          hit && (button === hit || button.contains(hit) || button.shadowRoot?.contains(hit)),
        ),
      };
    });
    const tapped = await resetButton.tap({ timeout: TIMEOUT.REACTS }).then(
      () => 'tapped',
      (error) => String(error.message).split('\n').slice(0, 6).join(' / '),
    );
    const backLive = await shown(page.getByRole('button', liveClock));
    const events = await page.evaluate(() => globalThis.__backToLiveEvents ?? []);
    check(
      'returning to live restores the home time',
      backLive,
      backLive
        ? ''
        : JSON.stringify({
            label: await page.locator('.scene-clock-trigger').getAttribute('aria-label'),
            tapped,
            place: resetPlace,
            events,
          }),
    );
    await page.keyboard.press('Escape');
    check('Escape closes the phone clock', await shown(clock, 'hidden'));
    await atRest();

    check(
      'the phone layout is used',
      (await page.locator('.viewer.mobile.portrait').count()) === 1,
    );
    check('the sheet starts collapsed', (await snap()) === 'collapsed');
    const [bar, canvas, rose] = [await box('.topbar'), await box(SCENE), await box('.compass')];
    check(
      'the 3D view takes most of the screen',
      canvas.height > PORTRAIT.height * 0.7,
      `${Math.round(canvas.height)} of ${PORTRAIT.height} px`,
    );
    check('the top controls float over the 3D view', overlap(canvas, bar));
    check(
      'the collapsed sheet leaves no bar at the bottom',
      !(await sheet.locator('.sheet-header').isVisible()) &&
        (await sheet.evaluate((e) => e.getBoundingClientRect().height)) <= 1 &&
        canvas.y + canvas.height >= PORTRAIT.height - 1,
    );
    check('the compass is on the 3D view, clear of the top bar', !overlap(rose, bar));
    const reset = await box('.reset-view');
    check(
      '"Reset view" is on the 3D view, clear of the top bar and the compass',
      reset !== null && !overlap(reset, bar) && !overlap(reset, rose),
    );
    const viewsBox = await box('.stage-tools .hud-views');
    check(
      '"Views" is on the 3D view beside "Reset view", clear of the top bar and the compass',
      viewsBox !== null &&
        (await page.getByRole('button', { name: 'Views', exact: true }).isVisible()) &&
        !overlap(viewsBox, bar) &&
        !overlap(viewsBox, rose) &&
        !overlap(viewsBox, reset),
    );
    const width = await page.evaluate(() => document.scrollingElement.scrollWidth);
    check('nothing is wider than the screen', width <= PORTRAIT.width, `${width} px`);
    const small = await page
      .locator(
        '.topbar button, .topbar select, .topbar sakuga-icon-button, .reset-view, .stage-tools .hud-tools, .stage-tools .hud-views',
      )
      .evaluateAll(missedTouches, TOUCH);
    check(
      `resting HUD controls take a touch at least ${TOUCH} px across`,
      small.length === 0,
      small.join(', '),
    );

    const unnamed = () =>
      page
        .locator('button, select, input:not([type=hidden]), textarea, [role=tab], [role=radio]')
        .evaluateAll((controls) =>
          controls
            .filter((c) => c.getClientRects().length > 0)
            .filter(
              (c) =>
                !(
                  c.getAttribute('aria-label') ||
                  c.labels?.[0]?.textContent.trim() ||
                  c.textContent.trim() ||
                  c.title ||
                  c.getRootNode().host?.textContent.trim()
                ),
            )
            .map((c) => c.outerHTML.slice(0, 80)),
        );
    const named = async (where) => {
      const list = await unnamed();
      check(`every control ${where} has a name`, list.length === 0, list.slice(0, 3).join(' | '));
    };
    await named('of the default view');

    await atRest();
    const resting = await draws();
    const middle = { x: canvas.x + canvas.width / 2, y: canvas.y + canvas.height / 2 };
    await touch('touchStart', middle.x, middle.y);
    for (let step = 1; step <= 5; step++) await touch('touchMove', middle.x + step * 12, middle.y);
    await touch('touchEnd');
    await drawsAfter(page, resting, 'the view drawn for the finger');
    await atRest();
    const orbited = (await draws()) - resting;
    check('turning the view with a finger draws it', orbited > 0, `${orbited} draw calls`);
    const beforeReset = await draws();
    await page.getByRole('button', { name: /Reset view/ }).tap();
    await drawsAfter(page, beforeReset, 'the view drawn for "Reset view"');
    const back = (await draws()) - beforeReset;
    check('"Reset view" draws it again', back > 0, `${back} draw calls`);
    const rested = (await atRest()) && (await idleDraws(page)) === 0;
    check('and it comes to rest again', rested);
    const ratio = await page.locator(SCENE).evaluate((c) => c.width / c.clientWidth);
    check(
      'the canvas is not drawn finer than 1.5 device pixels',
      ratio <= 1.5 + 0.01,
      ratio.toFixed(2),
    );

    const app = await page.evaluate(async () => {
      const link = document.querySelector('link[rel=manifest]');
      if (!link) return { link: false };
      const response = await fetch(link.href, { credentials: 'include' });
      const manifest = response.ok ? await response.json() : {};
      const icons = [];
      for (const icon of manifest.icons ?? [])
        icons.push((await fetch(new URL(icon.src, link.href), { credentials: 'include' })).status);
      return {
        link: true,
        credentials: link.crossOrigin,
        status: response.status,
        type: response.headers.get('content-type'),
        display: manifest.display,
        icons,
      };
    });
    check(
      'the web app manifest is served and asks for a standalone window',
      app.link && app.status === 200 && app.display === 'standalone',
      JSON.stringify(app),
    );
    check(
      'the manifest is fetched with credentials (the site is behind a sign-on)',
      app.credentials === 'use-credentials',
    );
    check(
      'its icons are served',
      app.icons?.length >= 3 && app.icons.every((status) => status === 200),
    );

    await openPhonePanel(page, 'View controls');
    await snapped('half');
    check('a choice in Tools opens its panel', (await snap()) === 'half');
    check(
      'the View panel shows',
      await page
        .getByRole('region', { name: 'View controls' })
        .waitFor({ timeout: TIMEOUT.REACTS })
        .then(
          () => true,
          () => false,
        ),
    );
    await named('of the View panel');
    const quality = page.getByRole('group', { name: 'Quality' });
    if ((await quality.count()) === 0) {
      console.log('skip  the Quality control: a build before #110');
    } else {
      const names = await quality
        .getByRole('radio')
        .evaluateAll((radios) =>
          radios.map(
            (r) => r.getAttribute('aria-label') ?? r.closest('label')?.textContent?.trim(),
          ),
        );
      check(
        'the View panel offers the quality setting in a phone\u2019s words',
        names.join(', ') === 'Fast, Automatic, Always beautiful',
        names.join(', '),
      );
      check('a phone starts on "Automatic"', await quality.getByLabel('Automatic').isChecked());
      await quality.getByLabel('Fast', { exact: true }).tap();
      check(
        'a chosen quality is remembered on the device',
        (await page.evaluate(() => window.localStorage.getItem('my-home.quality'))) === 'fast',
      );
      await quality.getByLabel('Automatic').tap();
    }
    const half = await box(SCENE);
    check(
      'the 3D view ends where the open sheet begins',
      !overlap(half, await box('.sheet')) && half.height < canvas.height,
    );
    const smallHeader = await sheet
      .locator('.sheet-header sakuga-icon-button')
      .evaluateAll(missedTouches, TOUCH);
    check(
      `sheet controls take a touch at least ${TOUCH} px across`,
      smallHeader.length === 0,
      smallHeader.join(', '),
    );
    await page.getByRole('button', { name: 'Close the panel' }).tap();
    await snapped('collapsed');
    check('Close gives the 3D view its full height again', (await snap()) === 'collapsed');
    await openPhonePanel(page, 'View controls');
    await snapped('half');
    await page.getByRole('button', { name: 'Make the panel larger' }).tap();
    await snapped('full');
    check('the sheet opens to the full height', (await snap()) === 'full');
    await page.getByRole('button', { name: 'Close the panel' }).tap();
    await snapped('collapsed');
    check('Close collapses the full sheet', (await snap()) === 'collapsed');

    await openPhonePanel(page, /^Photos \(/);
    await snapped('half');
    const gallery = page.getByRole('region', { name: 'Photos', exact: true });
    const scroll = await gallery.evaluate((element) => {
      const style = window.getComputedStyle(element);
      return {
        x: style.overflowX,
        y: style.overflowY,
        width: style.scrollbarWidth,
        extra: element.scrollWidth - element.clientWidth,
      };
    });
    check(
      'Photos uses a thin vertical scrollbar without sideways overflow',
      scroll.x === 'hidden' && scroll.y === 'auto' && scroll.width === 'thin' && scroll.extra <= 1,
      JSON.stringify(scroll),
    );
    const tiles = gallery.locator('.thumbnails sakuga-card');
    if ((await tiles.count()) > 0) {
      const padding = await tiles.first().evaluate((tile) => {
        const face = tile.shadowRoot?.querySelector('[part="card"]');
        return face && window.getComputedStyle(face).padding;
      });
      check('the photo fills its card without a paper inset', padding === '0px', String(padding));
    }
    await page.getByRole('button', { name: 'Close the panel' }).tap();
    await snapped('collapsed');

    const levelChip = page.getByRole('button', { name: /^Level: / });
    await levelChip.tap();
    const levels = page.getByRole('radiogroup', { name: 'Show up to level' }).getByRole('radio');
    const lowest = levels.last();
    const lowestName = await lowest.getAttribute('aria-label');
    await lowest.tap();
    await page
      .getByRole('radiogroup', { name: 'Show up to level' })
      .getByRole('radio', { name: lowestName, exact: true, checked: true })
      .waitFor({ timeout: TIMEOUT.REACTS })
      .catch(() => {});
    check(
      `the level switches to "${lowestName}"`,
      (await lowest.getAttribute('aria-checked')) === 'true',
    );
    await levelChip.tap();
    check('room names are off on a fresh visit', (await page.locator('.room-label').count()) === 0);
    await openPhonePanel(page, 'View controls');
    await snapped('half');
    const roomNames = page
      .getByRole('region', { name: 'View controls' })
      .getByRole('switch', { name: 'Room names', exact: true });
    if ((await roomNames.getAttribute('aria-checked')) !== 'true') await roomNames.tap();
    await page.getByRole('button', { name: 'Close the panel' }).tap();
    await snapped('collapsed');
    await page
      .locator('.room-label')
      .first()
      .waitFor({ timeout: TIMEOUT.REACTS })
      .catch(() => {});
    check(
      'room names show once switched on and the building is cut away',
      (await page.locator('.room-label').count()) > 0,
    );

    const editButton = page.getByRole('switch', { name: 'Edit', exact: true });
    const editing = async () => (await editButton.getAttribute('aria-checked')) === 'true';
    const editBadge = page.getByRole('status', { name: 'Edit mode' });
    check(
      'a fresh visit is in view mode: the stage tools offer "Edit", off',
      (await editButton.count()) === 1 &&
        !(await editing()) &&
        (await editButton.evaluate((e) => !!(e.getRootNode().host ?? e).closest('.stage-tools'))),
    );
    check('no edit-mode indicator shows in view mode', (await editBadge.count()) === 0);
    const smallEdit = await editButton.evaluateAll(missedTouches, TOUCH);
    check(
      `the Edit switch takes a touch at least ${TOUCH} px across`,
      smallEdit.length === 0,
      smallEdit.join(', '),
    );

    await openPhonePanel(page, 'Furniture controls');
    await snapped('half');
    const furniture = page.getByRole('region', { name: 'Furniture' });
    check('the Furniture panel shows', await furniture.isVisible());
    await named('of the Furniture panel');
    check(
      'there is no layout manager',
      (await furniture.getByRole('group', { name: 'Layout' }).count()) === 0 &&
        (await furniture.getByRole('button', { name: 'New', exact: true }).count()) === 0,
    );
    const saved = () => furniture.getByRole('status').filter({ hasText: 'All changes saved' });
    await saved().waitFor({ timeout: TIMEOUT.ANSWER });
    check(
      'in view mode the panel offers nothing to place, undo or delete',
      (await furniture.locator('.catalog-item').count()) === 0 &&
        (await furniture.getByRole('button', { name: /^(Undo|Redo|Delete)$/ }).count()) === 0,
    );
    await editButton.tap();
    await editIs(true);
    check(
      '"Edit" turns edit mode on: the switch is on and an indicator shows',
      (await editing()) && (await editBadge.isVisible()),
    );
    const addButton = page.getByRole('button', { name: 'Add furniture' });
    const addPicker = page.getByRole('region', { name: 'Add furniture' });
    const toolbar = page.getByRole('toolbar', { name: /: edit$/ });
    await addButton.tap();
    const created = page.waitForResponse(
      (response) =>
        response.request().method() === 'POST' &&
        /\/api\/homes\/[^/]+\/placements$/.test(new URL(response.url()).pathname),
      { timeout: TIMEOUT.ANSWER },
    );
    const catalog = addPicker.locator('.catalog-item');
    await catalog.first().waitFor({ timeout: TIMEOUT.REACTS });
    const solid = catalog.filter({ hasText: /wardrobe|desk|table/i });
    await ((await solid.count()) > 0 ? solid : catalog).first().tap();
    await toolbar.waitFor({ timeout: TIMEOUT.REACTS });
    check(
      'a tap in the catalog places an item, selects it and closes the picker',
      !(await addPicker.isVisible()) && (await snap()) === 'collapsed',
    );
    check('the placement is saved', (await created).ok());
    await openPhonePanel(page, 'Furniture controls');
    await saved().waitFor({ timeout: TIMEOUT.ANSWER });
    check('the item is saved as one placement', active().length === 1, `${active().length}`);
    check(
      'it gets the id the server gave it',
      (await furniture.getByLabel('Selected item').textContent()).includes('Mobile smoke · 1'),
    );

    await page.getByRole('button', { name: 'Close the panel' }).tap();
    await snapped('collapsed');
    await toolbar.waitFor({ timeout: TIMEOUT.REACTS });
    const view = await box(SCENE);
    const tools = await toolbar.boundingBox();
    check(
      'the selected item has a floating toolbar inside the 3D view',
      tools.x >= view.x &&
        tools.x + tools.width <= view.x + view.width + 1 &&
        tools.y >= view.y &&
        tools.y + tools.height <= view.y + view.height + 1,
    );
    const smallTools = await toolbar.locator('button, a').evaluateAll(missedTouches, TOUCH);
    check(
      `its buttons take a touch at least ${TOUCH} px across`,
      smallTools.length === 0,
      smallTools.join(', '),
    );

    const items = async () => active();
    const afterSave = async () => {
      await written();
      return items();
    };
    const onItem = async () => {
      const at = await toolbar.boundingBox();
      return { x: at.x + at.width / 2, y: at.y + at.height / 2 + 44 + 1 };
    };

    const [placed] = await items();
    await atRest();
    const from = await onItem();
    void touch('touchStart', from.x, from.y);
    const dragPath = [14, 16, 18, 20, 22, 24];
    const dropped = { x: from.x, y: from.y + dragPath.at(-1) };
    void touch('touchMove', from.x, from.y + dragPath[0]);
    for (const dy of dragPath.slice(1)) {
      await touch('touchMove', from.x, from.y + dy);
      await reacted(page);
    }
    await touch('touchEnd');
    const distance = (a, b) => Math.hypot(a.position.x - b.position.x, a.position.z - b.position.z);
    const [moved] = await afterSave();
    check(
      'dragging the item with a finger moves it',
      distance(moved, placed) > 0.05,
      `${distance(moved, placed).toFixed(2)} m`,
    );

    await toolbar.getByRole('button', { name: 'Rotate left' }).tap();
    const [turned] = await afterSave();
    check('the toolbar rotates it', turned.rotationY !== moved.rotationY);

    await atRest();
    await touch('touchStart', dropped.x, dropped.y);
    await snapped('half');
    await touch('touchEnd');
    await snapped('half');
    check(
      'a long press opens the furniture panel on the item',
      (await snap()) === 'half' && (await furniture.getByLabel('Selected item').isVisible()),
    );
    const [stayed] = await afterSave();
    check('the long press does not move it', distance(stayed, turned) < 0.01);

    await toolbar.getByRole('button', { name: 'Duplicate' }).tap();
    check('the toolbar duplicates it', (await afterSave()).length === 2);
    await toolbar.getByRole('button', { name: 'Delete' }).tap();
    check('the toolbar deletes the copy', (await afterSave()).length === 1);
    check('without a selection the toolbar is gone', (await toolbar.count()) === 0);

    const wallCreated = page.waitForResponse(
      (response) =>
        response.request().method() === 'POST' &&
        /\/api\/homes\/[^/]+\/placements$/.test(new URL(response.url()).pathname),
      { timeout: TIMEOUT.ANSWER },
    );
    await addButton.tap();
    await addPicker.getByRole('button', { name: /Wall cabinet/ }).tap();
    const wallResponse = await wallCreated;
    const posted = wallResponse.request().postDataJSON();
    check(
      'a wall cabinet is placed on a wall at its height',
      posted.mounting === 'wall' && posted.elevation === 1.33,
      `${posted.mounting} ${posted.elevation}`,
    );
    const cabinetId = (await wallResponse.json()).id;
    await openPhonePanel(page, 'Furniture controls');
    await saved().waitFor({ timeout: TIMEOUT.ANSWER });
    const height = furniture.getByLabel('Height above the floor in cm');
    check('the panel shows its height in cm', (await height.inputValue()) === '133');
    await page.getByRole('button', { name: 'Close the panel' }).tap();
    await snapped('collapsed');
    await toolbar.waitFor({ timeout: TIMEOUT.REACTS });
    const elevation = () => fake.get(cabinetId)?.elevation;
    const heightIs = async (value) => {
      await written();
      return Math.abs((elevation() ?? 0) - value) < 1e-6;
    };
    await toolbar.getByRole('button', { name: 'Raise 5 cm' }).tap();
    check('▲ raises it by 5 cm', await heightIs(1.38), `${elevation()}`);
    await toolbar.getByRole('button', { name: 'Lower 5 cm' }).tap();
    check('▼ lowers it by 5 cm', await heightIs(1.33), `${elevation()}`);
    await toolbar.getByRole('button', { name: 'Delete' }).tap();
    check('and the toolbar deletes it', (await afterSave()).length === 1);
    await editButton.tap();
    await editIs(false);
    check(
      'leaving edit mode takes the tools and the indicator away',
      (await toolbar.count()) === 0 && (await editBadge.count()) === 0 && !(await editing()),
    );
    const beforeView = (await items())[0];
    const writesBefore = answered;
    void touch('touchStart', dropped.x, dropped.y);
    for (const step of [1, 2, 3, 4, 5, 6, 7, 8, 7, 6, 5, 4, 3, 2, 1, 0]) {
      await touch('touchMove', dropped.x, dropped.y + step * 3);
      await reacted(page);
    }
    await touch('touchEnd');
    await atRest();
    const afterView = (await afterSave())[0];
    check(
      'a drag in view mode moves nothing',
      distance(afterView, beforeView) < 0.01 &&
        afterView.rotationY === beforeView.rotationY &&
        answered === writesBefore,
    );
    await openPhonePanel(page, 'Furniture controls');
    await snapped('half');

    await page.getByRole('button', { name: 'Walk and take photos' }).tap();
    await page.locator('[data-testid=walk-hud]').waitFor({ timeout: TIMEOUT.ANSWER });
    check(
      'walking hides the top bar and the sheet',
      (await page.locator('.topbar').count()) === 0 && (await sheet.count()) === 0,
    );
    check('the movement pad is there', await page.locator('.joystick').isVisible());
    await page.getByRole('button', { name: /Exit/ }).tap();
    await sheet.waitFor({ timeout: TIMEOUT.ANSWER });
    check(
      'leaving walk mode brings the panel back',
      (await snap()) === 'half' && (await furniture.isVisible()),
    );

    await page.setViewportSize(LANDSCAPE);
    await until(
      page,
      'the sheet at the side, held across',
      (w) => window.innerWidth === w && document.querySelector('.sheet.sheet-side') !== null,
      LANDSCAPE.width,
      { timeout: TIMEOUT.REACTS },
    ).catch((error) => console.log(`      (${error.message})`));
    await snapped('half');
    await until(
      page,
      'the 3D view to make room for the sheet at the side',
      (scene) => {
        const view = document.querySelector(scene)?.getBoundingClientRect();
        const side = document.querySelector('.sheet')?.getBoundingClientRect();
        return Boolean(view && side) && view.right <= side.left + 1;
      },
      SCENE,
      { timeout: TIMEOUT.REACTS },
    ).catch((error) => console.log(`      (${error.message})`));
    check(
      'held across, the sheet is at the side',
      (await page.locator('.sheet.sheet-side').count()) === 1,
    );
    const side = await box('.sheet');
    const wide = await box(SCENE);
    check(
      'the 3D view keeps most of the width beside the open sheet',
      !overlap(wide, side) && wide.width > LANDSCAPE.width * 0.5,
      `${Math.round(wide.width)} of ${LANDSCAPE.width} px`,
    );
    await page.getByRole('button', { name: 'Close the panel' }).tap();
    await page
      .waitForFunction(
        () => document.querySelector('.sheet')?.getBoundingClientRect().width <= 1,
        undefined,
        { timeout: TIMEOUT.ANSWER },
      )
      .catch(() => undefined);
    await snapped('collapsed');
    const collapsedWidth = await sheet.evaluate((e) => e.getBoundingClientRect().width);
    check(
      'collapsed, the side sheet leaves its full width to the view',
      collapsedWidth <= 1 && !(await sheet.locator('.sheet-header').isVisible()),
      `${Math.round(collapsedWidth)} px`,
    );
    await page.screenshot({
      path: out.replace(/\.png$/, '-landscape.png'),
      timeout: TIMEOUT.SHOT,
    });
    await page.setViewportSize(PORTRAIT);
    await until(
      page,
      'the sheet along the bottom again',
      (w) => window.innerWidth === w && document.querySelector('.sheet.sheet-side') === null,
      PORTRAIT.width,
      { timeout: TIMEOUT.REACTS },
    ).catch((error) => console.log(`      (${error.message})`));
    await snapped('collapsed');

    await openPhonePanel(page, 'Furniture controls');
    await snapped('half');
    await page.screenshot({ path: out, timeout: TIMEOUT.SHOT });
    check(
      'no console or page errors',
      errors.length === 0,
      errors.slice(0, 5).map(redact).join(' | '),
    );
    check(
      'every placement write was answered in the browser',
      answered >= 5,
      `${answered} answered`,
    );
    check('nothing was written', blocked.length === 0, blocked.join(', '));
    console.log(`screenshot ${out}`);
    await context.close();
    lap('layout');

    await deviceChecks();
  } finally {
    await browser.close();
  }
}

smoke(process.argv[2], process.argv[3]).then(
  () => {
    console.log(failures.length ? `FAILED: ${failures.join('; ')}` : 'mobile smoke test passed');
    process.exit(failures.length ? 1 : 0);
  },
  (error) => {
    console.error(`FAILED: ${redact(error.message)}`);
    process.exit(1);
  },
);
