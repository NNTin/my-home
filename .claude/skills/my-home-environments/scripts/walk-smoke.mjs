import { createRequire } from 'node:module';
import path from 'node:path';
import { answeredInfrastructure } from './infrastructure.mjs';
import { siteBase } from './site-base.mjs';
import { loadingScreenGone, SCENE } from './scene.mjs';
import { TIMEOUT } from './timeouts.mjs';
import {
  figureAt,
  figureCondition,
  figureStill,
  holding,
  settled,
  until,
  WALK_HUD,
  watchDuring,
} from './waits.mjs';

const require = createRequire(path.join(process.env.MY_HOME_PLAYWRIGHT_DIR, 'package.json'));
const { chromium } = require('playwright');

const token = process.env.SITE_TOKEN ?? '';
const redact = (text) => {
  let out = String(text).replace(/eyJ[\w-]+\.[\w-]+\.[\w-]+/g, '[redacted-jwt]');
  if (token.length >= 8) out = out.split(token).join('[redacted]');
  return out;
};

const failures = [];
const QUIET_MS = 1500;
const STEER_STEPS = 400;

const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok   ' : 'FAIL '} ${name}${detail ? `: ${detail}` : ''}`);
  if (!ok) failures.push(name);
};

async function smoke(out) {
  const base = siteBase();
  const host = new URL(base).host;
  const browser = await chromium.launch({
    args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  try {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    });
    await context.route('**/*', (route) => {
      const request = route.request();
      if (new URL(request.url()).host !== host) return route.continue();
      if (answeredInfrastructure(route, host)) return;
      if (!['GET', 'HEAD'].includes(request.method())) return route.abort();
      return route.continue({
        headers: { ...request.headers(), authorization: `Bearer ${token}` },
      });
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(`console: ${message.text()}`);
    });
    page.on('requestfailed', (request) => {
      const reason = request.failure()?.errorText ?? '';
      if (reason.includes('ERR_ABORTED')) return;
      console.log(
        `note  request failed: ${request.method()} ${new URL(request.url()).pathname} (${reason})`,
      );
    });

    await page.goto(new URL('/?walk=first', base).href, {
      waitUntil: 'networkidle',
      timeout: TIMEOUT.PAGE,
    });
    if (new URL(page.url()).host !== host)
      throw new Error('ended on another host (login redirect?)');
    await page.waitForSelector(SCENE, { timeout: TIMEOUT.APPEARS });
    const hud = page.locator(WALK_HUD);
    await hud.waitFor({ timeout: TIMEOUT.APPEARS });
    check(
      'the loading screen goes once the view is in',
      await loadingScreenGone(page, TIMEOUT.SETTLE).then(
        () => true,
        () => false,
      ),
    );
    await settled(page);

    const figure = async () => {
      const data = await hud.evaluate((element) => ({ ...element.dataset }));
      return { x: Number(data.x), z: Number(data.z), yaw: Number(data.yaw), level: data.level };
    };
    const where = () => page.locator('.walk-where').innerText();
    const pad = async (dx, dy, what, condition, timeout = TIMEOUT.ANSWER) => {
      const box = await page.locator('.joystick').boundingBox();
      const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
      await holding(page, 'the pad', what, condition, undefined, {
        timeout,
        press: async () => {
          await page.mouse.move(x, y);
          await page.mouse.down();
          await page.mouse.move(x + dx, y + dy, { steps: 5 });
        },
        release: () => page.mouse.up(),
      }).catch((error) => console.log(`      (${error.message})`));
      await figureStill(page).catch((error) => console.log(`      (${error.message})`));
    };
    const walkedFrom = (f, [x, z, metres]) => Math.hypot(f.x - x, f.z - z) > metres;

    const start = await figure();
    console.log(`start ${JSON.stringify(start)} in "${await where()}"`);
    check('the figure starts on a level', start.level !== '', start.level);
    const pads = await page.locator('.joystick').boundingBox();
    const shutter = await page.locator('.shutter').boundingBox();
    check('the movement pad is on screen', pads.x >= 0 && pads.y + pads.height <= 844);
    check(
      'the camera button is on screen',
      shutter.x + shutter.width <= 390 && shutter.y + shutter.height <= 844,
    );

    const moved = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

    const map = page.locator('.walk-map-svg');
    const onMap = async () => ({
      level: await map.getAttribute('data-level'),
      ...(await map
        .locator('.map-figure')
        .evaluate((e) => ({ x: Number(e.dataset.x), z: Number(e.dataset.z) }))),
    });
    const mapMatches = async () => {
      const [f, m] = [await figure(), await onMap()];
      return m.level === f.level && moved(f, m) < 0.05;
    };
    check(
      'the minimap shows the figure where it is',
      await mapMatches(),
      JSON.stringify(await onMap()),
    );
    const overlaps = (a, b) =>
      a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
    const mapBox = await page.locator('.walk-map').boundingBox();
    const others = [];
    for (const selector of [
      '.joystick',
      '.shutter',
      '.walk-tilt',
      '.walk-bar > *',
      '.walk-actions > *',
      '.compass',
    ]) {
      for (const element of await page.locator(selector).all()) {
        const box = await element.boundingBox();
        if (box && overlaps(mapBox, box)) others.push(selector);
      }
    }
    check(
      'the minimap is on screen and covers no control',
      mapBox.x >= 0 &&
        mapBox.x + mapBox.width <= 390 &&
        mapBox.y + mapBox.height <= 844 &&
        others.length === 0,
      others.join(', '),
    );
    await pad(
      0,
      -44,
      'the figure to walk 0.5 m',
      figureCondition(walkedFrom, [start.x, start.z, 0.5]),
    );
    const walked = await figure();
    check(
      'pushing the pad up walks the figure',
      moved(walked, start) > 0.5,
      `${moved(walked, start).toFixed(2)} m`,
    );

    await pad(
      -44,
      0,
      'the figure to turn left',
      figureCondition((f, yaw) => Math.abs(f.yaw - yaw) > 0.3, walked.yaw),
    );
    const turned = await figure();
    check('pushing the pad left turns it left', Math.abs(turned.yaw - walked.yaw) > 0.3);

    const rest = await figure();
    const after = await watchDuring(page, QUIET_MS, () => {
      const { x, z } = document.querySelector('[data-testid=walk-hud]').dataset;
      return [x, z];
    });
    check(
      'it stands still when the pad is released',
      after.changes === 0 && moved(await figure(), rest) === 0,
      `${after.changes} changes in ${QUIET_MS} ms`,
    );
    check('the minimap followed the walk', await mapMatches(), JSON.stringify(await onMap()));

    await page.getByRole('button', { name: 'Overview' }).click();
    await settled(page);
    check(
      'the overview has no look layer over the canvas',
      (await page.locator('.walk-look').count()) === 0,
    );
    await page.screenshot({ path: out, timeout: TIMEOUT.SHOT });

    await page.locator('.walk-map').click();
    const stair = await page.locator('.walk-map-large .walk-map-svg').evaluate((svg, level) => {
      const element = [...svg.querySelectorAll('.map-stair')].find((e) => e.dataset.from === level);
      if (!element) return undefined;
      const centres = element
        .getAttribute('d')
        .split('Z')
        .filter((part) => part.includes('M'))
        .map((part) => {
          const points = part
            .replace('M', '')
            .split('L')
            .map((p) => p.trim().split(' ').map(Number));
          return [0, 1].map((i) => points.reduce((sum, p) => sum + p[i], 0) / points.length);
        });
      return { id: element.dataset.stair, to: element.dataset.to, centres };
    }, start.level);
    if (!stair) {
      check('a stair leads up from the starting level', false, start.level);
      await page.getByRole('button', { name: 'Close the map' }).click();
    } else {
      const [first, second = first] = stair.centres;
      const foot = [first[0] - (second[0] - first[0]) * 2, first[1] - (second[1] - first[1]) * 2];
      await page.getByRole('button', { name: /Move/ }).click();
      const screenOf = ([x, z]) =>
        page.evaluate(
          ([x, z]) => {
            const m = document.querySelector('.walk-map-large .walk-map-svg > g')?.getScreenCTM();
            return m ? [m.a * x + m.c * z + m.e, m.b * x + m.d * z + m.f] : null;
          },
          [x, z],
        );
      const closed = () =>
        page
          .locator('.walk-map-large')
          .waitFor({ state: 'detached', timeout: TIMEOUT.REACTS })
          .then(
            () => true,
            () => false,
          );
      const atStair = (at) =>
        moved(at, { x: foot[0], z: foot[1] }) < 0.5 ||
        moved(at, { x: first[0], z: first[1] }) < 0.5;
      const [fx, fy] = await screenOf(foot);
      await page.mouse.click(fx, fy);
      if (!(await closed())) {
        const spot = await screenOf(first);
        if (spot) {
          await page.mouse.click(spot[0], spot[1]);
          await closed();
        }
      }
      await figureAt(
        page,
        'at the stair',
        (f, [foot, first]) =>
          Math.hypot(f.x - foot[0], f.z - foot[1]) < 0.5 ||
          Math.hypot(f.x - first[0], f.z - first[1]) < 0.5,
        [foot, first],
        { timeout: TIMEOUT.REACTS },
      ).catch((error) => console.log(`      (${error.message})`));
      const placed = await figure();
      check(
        'a tap on the enlarged map puts the figure at the stair',
        atStair(placed),
        `${placed.x.toFixed(2)}, ${placed.z.toFixed(2)}`,
      );
      const steer = async ([tx, tz], reach = 0.2) => {
        const box = await page.locator('.joystick').boundingBox();
        const [cx, cy] = [box.x + box.width / 2, box.y + box.height / 2];
        await page.mouse.move(cx, cy);
        await page.mouse.down();
        for (let step = 0; step < STEER_STEPS; step++) {
          const f = await figure();
          const [dx, dz] = [tx - f.x, tz - f.z];
          const distance = Math.hypot(dx, dz);
          if (distance < reach) break;
          let diff = Math.atan2(-dx, -dz) - f.yaw;
          diff = ((((diff + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI;
          const kx = Math.max(-44, Math.min(44, -diff * 50));
          const ky = Math.abs(diff) < 0.35 ? -Math.min(36, 8 + distance * 60) : 0;
          await page.mouse.move(cx + kx, cy + ky);
          const shown = await until(
            page,
            'the walk HUD to show the figure after a step of the pad',
            figureCondition(
              (now, was) => now.x !== was.x || now.z !== was.z || now.yaw !== was.yaw,
              f,
            ),
            undefined,
            { timeout: TIMEOUT.REACTS },
          ).then(
            () => true,
            () => false,
          );
          if (!shown) break;
        }
        await page.mouse.move(cx, cy);
        await page.mouse.up();
      };
      const last = stair.centres.at(-1);
      const before = stair.centres.at(-2) ?? first;
      const beyond = [last[0] + (last[0] - before[0]) * 3, last[1] + (last[1] - before[1]) * 3];
      for (const point of [...stair.centres, beyond]) {
        await steer(point);
        if ((await figure()).level === stair.to) break;
      }
      await figureStill(page).catch((error) => console.log(`      (${error.message})`));
      const top = await figure();
      check(
        'the pad walks the figure up the stair',
        top.level === stair.to,
        `${start.level} -> ${top.level}`,
      );
      check(
        'the minimap switches level on the stair and keeps tracking the figure',
        await mapMatches(),
        JSON.stringify(await onMap()),
      );
      await page.screenshot({
        path: out.replace(/\.png$/, '-stair.png'),
        timeout: TIMEOUT.SHOT,
      });
    }
    console.log(`end ${JSON.stringify(await figure())} in "${await where()}"`);
    const exit = async (label) => {
      const before = errors.length;
      await page.getByRole('button', { name: /Exit/ }).click();
      await hud.waitFor({ state: 'detached', timeout: TIMEOUT.APPEARS });
      await settled(page).catch((error) => console.log(`      (${error.message})`));
      check(
        `leaving ${label} logs no error`,
        errors.length === before,
        errors
          .slice(before, before + 3)
          .map(redact)
          .join(' | '),
      );
    };
    const open = async (path) => {
      await page.goto(new URL(path, base).href, {
        waitUntil: 'networkidle',
        timeout: TIMEOUT.PAGE,
      });
      await hud.waitFor({ timeout: TIMEOUT.APPEARS });
      await loadingScreenGone(page, TIMEOUT.PAGE);
      await settled(page);
    };
    await exit('the overview of a walk');
    await open('/?walk=third');
    await exit('the overview opened by address');
    await open('/?walk=first');
    await page.reload({ waitUntil: 'networkidle', timeout: TIMEOUT.PAGE });
    await hud.waitFor({ timeout: TIMEOUT.APPEARS });
    await loadingScreenGone(page, TIMEOUT.PAGE);
    await settled(page);
    await exit('a walk restored after a reload');

    const inPath = async (mounting) => {
      await open('/?walk=first');
      const from = await figure();
      const [dx, dz] = [-Math.sin(from.yaw), -Math.cos(from.yaw)];
      const at = (d) => ({ x: from.x + dx * d, z: from.z + dz * d });
      const now = new Date().toISOString();
      const piece = (id, typeId, position, mount, elevation) => ({
        id,
        homeId: '',
        typeId,
        name: `Smoke · ${id}`,
        levelId: from.level,
        roomId: null,
        position,
        rotationY: Math.atan2(dx, dz),
        mounting: mount,
        elevation,
        params: {},
        version: 1,
        createdAt: now,
        updatedAt: now,
        removedAt: null,
        purgeAt: null,
      });
      await page.route(/\/api\/homes\/[^/]+\/placements(\?|$)/, async (route) => {
        if (route.request().method() !== 'GET') return route.abort();
        const response = await route.fetch({
          headers: { ...route.request().headers(), authorization: `Bearer ${token}` },
        });
        const body = await response.json();
        const homeId = new URL(route.request().url()).pathname.split('/')[3];
        const extra = [
          piece(
            'smoke-wall-cabinet',
            'kitchen.wall-cabinet',
            at(0.6),
            mounting,
            mounting === 'wall' ? 1.33 : 0,
          ),
          piece('smoke-downlight', 'fixture.downlight', at(0.8), 'ceiling', 0),
        ].map((p) => ({ ...p, homeId }));
        return route.fulfill({ response, json: { items: [...body.items, ...extra] } });
      });
      await page.reload({ waitUntil: 'networkidle', timeout: TIMEOUT.PAGE });
      await hud.waitFor({ timeout: TIMEOUT.APPEARS });
      await loadingScreenGone(page, TIMEOUT.PAGE);
      await settled(page);
      const restored = await figure();
      await pad(
        0,
        -44,
        'the figure to walk 1.2 m, or to stop against what is in its path',
        figureCondition(
          (f, [x, z, quietMs], state) => {
            const shown = `${f.x.toFixed(2)},${f.z.toFixed(2)}`;
            const now = performance.now();
            if (state.shown !== shown) {
              state.moved = state.shown !== undefined;
              state.shown = shown;
              state.since = now;
            }
            const stopped = Boolean(state.moved) && now - state.since >= quietMs;
            return Math.hypot(f.x - x, f.z - z) >= 1.2 || stopped;
          },
          [restored.x, restored.z, QUIET_MS],
        ),
      );
      const distance = moved(await figure(), restored);
      await page.unroute(/\/api\/homes\/[^/]+\/placements(\?|$)/);
      await exit(`the walk past a ${mounting} cabinet`);
      return { distance, restored: moved(restored, from) };
    };
    const blocked = await inPath('floor');
    const under = await inPath('wall');
    check(
      'a cabinet standing on the floor in its path stops the figure',
      blocked.distance < 0.3 && blocked.restored < 0.05,
      `${blocked.distance.toFixed(2)} m`,
    );
    check(
      'the figure walks under a wall cabinet and a downlight in its path',
      under.distance > 0.9 && under.restored < 0.05,
      `${under.distance.toFixed(2)} m`,
    );
    await page.waitForLoadState('networkidle').catch(() => undefined);
    await page.goto(new URL('/?walk=first&quality=auto&stepdown=off&hints=off', base).href, {
      waitUntil: 'networkidle',
      timeout: TIMEOUT.PAGE,
    });
    await hud.waitFor({ timeout: TIMEOUT.APPEARS });
    const mark = () =>
      page
        .locator(SCENE)
        .first()
        .evaluate((c) => `${c.dataset.frame}/${c.dataset.tier}`);
    const refined = () =>
      page
        .waitForSelector(`${SCENE}[data-frame="settled"][data-tier="beautiful"]`, {
          timeout: TIMEOUT.SETTLE,
        })
        .then(
          () => true,
          () => false,
        );
    if ((await mark()).endsWith('/undefined')) {
      console.log('skip  the tiers while walking: a build before #110 (no data-tier)');
    } else if (!(await refined())) {
      console.log('skip  the tiers while walking: a build before #111 (no beautiful tier)');
    } else {
      const from = await figure();
      await page.evaluate(() => {
        window.__marks = [];
      });
      await pad(
        0,
        -44,
        'the figure to walk 0.8 m',
        figureCondition(
          (f, [x, z, metres, sceneSelector]) => {
            const scene = document.querySelector(sceneSelector);
            window.__marks.push(`${scene?.dataset.frame}/${scene?.dataset.tier}`);
            return Math.hypot(f.x - x, f.z - z) > metres;
          },
          [from.x, from.z, 0.8, SCENE],
        ),
      );
      const marks = await page.evaluate(() => window.__marks);
      const walking = marks.slice(Math.max(0, marks.indexOf('moving/fast')));
      check(
        'walking draws fast frames',
        walking[0] === 'moving/fast' && walking.every((m) => m === 'moving/fast'),
        [...new Set(marks)].join(', '),
      );
      check('and one beautiful frame refines the view when the figure stops', await refined());
    }
    await perfReadoutSideways(browser, { base, host });
    check(
      'no console or page errors',
      errors.length === 0,
      errors.slice(0, 5).map(redact).join(' | '),
    );
    console.log(`screenshot ${out}`);
  } finally {
    await browser.close();
  }
}

async function perfReadoutSideways(browser, { base, host }) {
  const context = await browser.newContext({
    viewport: { width: 844, height: 390 },
    hasTouch: true,
    isMobile: true,
    permissions: ['clipboard-read', 'clipboard-write'],
  });
  try {
    await context.route('**/*', (route) => {
      const request = route.request();
      if (new URL(request.url()).host !== host) return route.continue();
      if (answeredInfrastructure(route, host)) return;
      if (!['GET', 'HEAD'].includes(request.method())) return route.abort();
      return route.continue({
        headers: { ...request.headers(), authorization: `Bearer ${token}` },
      });
    });
    const page = await context.newPage();
    await page.goto(new URL('/?walk=first&perf=1&hints=off', base).href, {
      waitUntil: 'networkidle',
      timeout: TIMEOUT.PAGE,
    });
    await page.locator(WALK_HUD).waitFor({ timeout: TIMEOUT.APPEARS });
    await loadingScreenGone(page, TIMEOUT.PAGE);
    await settled(page);
    const readout = page.locator('.perf-readout');
    const fold = readout.getByRole('button', { name: /Perf/ });
    if ((await fold.count()) === 0) {
      console.log('skip  the perf readout held sideways: a build before #123 (no Copy button)');
      return;
    }
    const overlaps = (a, b) =>
      a.x < b.x + b.width - 1 &&
      b.x < a.x + a.width - 1 &&
      a.y < b.y + b.height - 1 &&
      b.y < a.y + a.height - 1;
    const controls = [
      '.walk-bar > *',
      '.walk-actions > *',
      '.joystick',
      '.shutter',
      '.walk-tilt',
      '.walk-map',
    ];
    const covered = async () => {
      const box = await readout.boundingBox();
      const hit = [];
      for (const selector of [...controls, '.compass']) {
        for (const element of await page.locator(selector).all()) {
          const other = await element.boundingBox();
          if (other && overlaps(box, other)) hit.push(selector);
        }
      }
      const inside =
        box.x >= 0 && box.y >= 0 && box.x + box.width <= 844 && box.y + box.height <= 390;
      return { ok: inside && hit.length === 0, detail: hit.join(', ') || JSON.stringify(box) };
    };
    const shown = [];
    for (const selector of controls) shown.push(await page.locator(selector).count());
    check(
      'held sideways: the walk controls are there',
      shown.every((n) => n > 0),
      controls.filter((_, i) => shown[i] === 0).join(', '),
    );
    check(
      'held sideways: the perf readout starts folded',
      (await fold.getAttribute('aria-expanded')) === 'false' &&
        (await readout.locator('dl').count()) === 0,
    );
    const folded = await covered();
    check('held sideways: the folded perf readout covers no control', folded.ok, folded.detail);
    await readout.getByRole('button', { name: 'Copy' }).tap();
    await readout
      .getByRole('button', { name: 'Copied' })
      .waitFor({ timeout: TIMEOUT.REACTS })
      .catch(() => {});
    const text = await page.evaluate(() => navigator.clipboard.readText()).catch(() => '');
    check(
      'held sideways: a tap on Copy copies the readout, with the walk and its level',
      /\| Mode \| walk, first person, (level "[^"]+"|outdoors) \|/.test(text) &&
        (await readout.getByRole('button', { name: 'Copied' }).count()) === 1,
      text.split('\n').find((line) => line.startsWith('| Mode')) ?? 'nothing on the clipboard',
    );
    await fold.tap();
    await readout
      .locator('dl')
      .waitFor({ timeout: TIMEOUT.REACTS })
      .catch(() => {});
    await settled(page).catch(() => {});
    const open = await covered();
    check(
      'held sideways: the open perf readout covers no control',
      (await readout.locator('dl').count()) === 1 && open.ok,
      open.detail,
    );
  } finally {
    await context.close();
  }
}

smoke(process.argv[2]).then(
  () => {
    console.log(failures.length ? `FAILED: ${failures.join('; ')}` : 'walk smoke test passed');
    process.exit(failures.length ? 1 : 0);
  },
  (error) => {
    console.error(`FAILED: ${redact(error.message)}`);
    process.exit(1);
  },
);
