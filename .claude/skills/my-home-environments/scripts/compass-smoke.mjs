import { createRequire } from 'node:module';
import path from 'node:path';
import { answeredInfrastructure } from './infrastructure.mjs';
import { siteBase } from './site-base.mjs';
import { loadingScreenGone } from './scene.mjs';
import { TIMEOUT } from './timeouts.mjs';
import { settled, until, WALK_HUD, watchDuring } from './waits.mjs';

const require = createRequire(path.join(process.env.MY_HOME_PLAYWRIGHT_DIR, 'package.json'));
const { chromium } = require('playwright');

const { SITE_TOKEN: token = '' } = process.env;
const base = siteBase();
const host = new URL(base).host;
const [out, photoFile] = process.argv.slice(2);
const auth = { authorization: `Bearer ${token}` };
const redact = (text) => {
  let safe = String(text).replace(/eyJ[\w-]+\.[\w-]+\.[\w-]+/g, '[redacted-jwt]');
  if (token.length >= 8) safe = safe.split(token).join('[redacted]');
  return safe;
};

const failures = [];
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok   ' : 'FAIL '} ${name}${detail === '' ? '' : `: ${detail}`}`);
  if (!ok) failures.push(name);
};
const deg = (radians) => (radians * 180) / Math.PI;
const apart = (a, b) => Math.abs(((((a - b) % 360) + 540) % 360) - 180);
const errors = [];
const HELD_KEY = 'compass-smoke.held';
const QUIET_MS = 1500;

const readView = () => {
  const hud = document.querySelector('[data-testid=walk-hud]');
  if (!hud) return undefined;
  const { yaw, pitch, x, z, mode } = hud.dataset;
  const degrees = (radians) => (radians * 180) / Math.PI;
  return {
    heading: ((-degrees(Number(yaw)) % 360) + 360) % 360,
    pitch: degrees(Number(pitch)),
    x: Number(x),
    z: Number(z),
    mode,
    still: document.documentElement.getAttribute('data-app-figure') === 'still',
  };
};

const viewIs = (target, view) => {
  if (!view) return false;
  const off = (a, b) => Math.abs(((((a - b) % 360) + 540) % 360) - 180);
  return (
    (target.heading === undefined || off(view.heading, target.heading[0]) < target.heading[1]) &&
    (target.pitch === undefined || Math.abs(view.pitch - target.pitch[0]) < target.pitch[1]) &&
    (target.mode === undefined || view.mode === target.mode) &&
    (target.from === undefined ||
      Math.hypot(view.x - target.from[0], view.z - target.from[1]) > target.from[2]) &&
    (!target.still || view.still)
  );
};

async function open(browser, initScript) {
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
    return route.continue({ headers: { ...request.headers(), ...auth } });
  });
  await context.addInitScript(() => {
    Object.defineProperty(window.navigator, 'mediaDevices', {
      configurable: true,
      value: undefined,
    });
  });
  await context.addInitScript((key) => {
    const init = JSON.parse(window.sessionStorage.getItem(key) ?? 'null');
    if (!init) return;
    window.__held = window.setInterval(
      () => window.dispatchEvent(new DeviceOrientationEvent('deviceorientationabsolute', init)),
      50,
    );
  }, HELD_KEY);
  await context.addInitScript(initScript);
  const page = await context.newPage();
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console: ${message.text()}`);
  });
  await page.goto(new URL('/?walk=first', base).href, {
    waitUntil: 'networkidle',
    timeout: TIMEOUT.PAGE,
  });
  if (new URL(page.url()).host !== host) throw new Error('ended on another host (login redirect?)');
  const hud = page.locator(WALK_HUD);
  await hud.waitFor({ timeout: TIMEOUT.PAGE });
  await loadingScreenGone(page, TIMEOUT.PAGE);
  await settled(page);

  const read = () => page.evaluate(readView);
  const settle = async (target, what) => {
    await until(
      page,
      `the view ${what}`,
      `(${viewIs})(${JSON.stringify(target)}, (${readView})())`,
      undefined,
      { timeout: TIMEOUT.REACTS, show: readView },
    ).catch((error) => console.log(`      (${error.message})`));
    return read();
  };
  const quiet = async () => (await watchDuring(page, QUIET_MS, readView)).last;
  const send = (type, init) =>
    page.evaluate(
      ([type, init]) => {
        const { webkitCompassHeading, webkitCompassAccuracy, ...rest } = init;
        const event = new DeviceOrientationEvent(type, rest);
        const define = (name, value) =>
          value !== undefined && Object.defineProperty(event, name, { value });
        define('webkitCompassHeading', webkitCompassHeading);
        define('webkitCompassAccuracy', webkitCompassAccuracy);
        window.dispatchEvent(event);
      },
      [type, init],
    );
  const pose = (bearing, beta = 90) => ({
    alpha: (360 - bearing) % 360,
    beta,
    gamma: 0,
    absolute: true,
  });
  const face = (bearing, beta) => send('deviceorientationabsolute', pose(bearing, beta));
  const stream = (type, init) =>
    page.evaluate(
      ([type, init]) => {
        const { webkitCompassHeading, webkitCompassAccuracy, ...rest } = init;
        const event = () => {
          const made = new DeviceOrientationEvent(type, rest);
          const define = (name, value) =>
            value !== undefined && Object.defineProperty(made, name, { value });
          define('webkitCompassHeading', webkitCompassHeading);
          define('webkitCompassAccuracy', webkitCompassAccuracy);
          return made;
        };
        window.clearInterval(window.__stream);
        window.__stream = window.setInterval(() => window.dispatchEvent(event()), 50);
      },
      [type, init],
    );
  const unstream = () => page.evaluate(() => window.clearInterval(window.__stream));
  const hold = (bearing, beta) =>
    page.evaluate(
      ([key, init]) => window.sessionStorage.setItem(key, JSON.stringify(init)),
      [HELD_KEY, pose(bearing, beta)],
    );
  const release = () =>
    page.evaluate((key) => {
      window.clearInterval(window.__held);
      window.sessionStorage.removeItem(key);
    }, HELD_KEY);
  const screenAngle = (angle) =>
    page.evaluate((angle) => {
      Object.defineProperty(screen.orientation, 'angle', { configurable: true, get: () => angle });
    }, angle);
  const button = (name) => page.getByRole('button', { name });
  const mode = (name) => page.getByRole('radio', { name });
  const openOptions = () => button('Walk options').click();
  await openOptions();
  const drag = async (dx, dy) => {
    await page.mouse.move(195, 420);
    await page.mouse.down();
    await page.mouse.move(195 + dx, 420 + dy, { steps: 5 });
    await page.mouse.up();
  };
  return {
    page,
    context,
    hud,
    read,
    settle,
    quiet,
    send,
    face,
    pose,
    stream,
    unstream,
    hold,
    release,
    screenAngle,
    button,
    mode,
    openOptions,
    drag,
  };
}

async function android(browser, home) {
  console.log('--- Android path: absolute alpha, no permission prompt');
  const north = home.building.northBearing?.value ?? 0;
  const declination = home.building.magneticDeclination?.value ?? 0;
  const plan = (bearing) => bearing + declination + north;
  const s = await open(browser, () => {
    DeviceOrientationEvent.requestPermission = () => Promise.resolve('granted');
  });
  const start = await s.read();

  check(
    'it starts in Manual mode, with one Sensors/Manual switch',
    start.mode === 'manual' &&
      (await s.mode(/Manual/).getAttribute('aria-checked')) === 'true' &&
      (await s.button(/Heading|Tilt o/).count()) === 0,
  );
  for (const [bearing, beta] of [
    [90, 60],
    [200, 120],
  ])
    await s.face(bearing, beta);
  const ignored = await s.quiet();
  check(
    'Manual mode: mocked orientation events change nothing',
    apart(ignored.heading, start.heading) < 0.3 && Math.abs(ignored.pitch - start.pitch) < 0.3,
  );
  await s.drag(0, -35);
  const looked = await s.settle({ pitch: [start.pitch + 10, 1] }, 'to look up 10°');
  await s.drag(35, 0);
  const turned = await s.settle({ heading: [start.heading + 10, 3] }, 'to turn 10°');
  check(
    'Manual mode: vertical and horizontal drags turn the view',
    Math.abs(looked.pitch - start.pitch - 10) < 1 && apart(turned.heading, start.heading + 10) < 3,
  );

  await s.mode(/Sensors/).click();
  await s.stream('deviceorientationabsolute', s.pose(0, 60));
  const down = await s.settle({ pitch: [-30, 3], heading: [plan(0), 3] }, 'to look down 30°');
  await s.unstream();
  check(
    'Sensor mode: tipping the phone down 30° looks down',
    Math.abs(down.pitch + 30) < 3,
    `${down.pitch.toFixed(1)}°`,
  );
  await s.face(0, 115);
  const up = await s.settle({ pitch: [25, 3] }, 'to look up 25°');
  check(
    'Sensor mode: tipping it up 25° looks up',
    Math.abs(up.pitch - 25) < 3,
    `${up.pitch.toFixed(1)}°`,
  );
  check(
    'Sensor mode: the view identifies its phone input',
    (await s.page.getByLabel('Turn the phone to look around').count()) === 1,
  );
  await s.page.screenshot({ path: out.replace(/\.png$/, '-tilt-up.png'), timeout: TIMEOUT.SHOT });

  const seen = [];
  for (const bearing of [0, 90, 180, 270]) {
    await s.face(bearing);
    const view = await s.settle({ heading: [plan(bearing), 3] }, `to face ${bearing}°`);
    seen.push(`${bearing}->${view.heading.toFixed(1)}`);
    check(
      `heading: bearing ${bearing}° faces plan heading ${plan(bearing)}°`,
      apart(view.heading, plan(bearing)) < 3,
    );
  }
  console.log(
    `      (bearing -> plan heading: ${seen.join(', ')}; north ${north}°, declination ${declination}°)`,
  );

  await s.face(350);
  let previous = await s.settle({ heading: [plan(350), 3] }, 'to face 350°');
  let smooth = true;
  for (const bearing of [358, 2, 10]) {
    await s.face(bearing);
    const view = await s.settle({ heading: [plan(bearing), 3] }, `to face ${bearing}°`);
    if (apart(view.heading, previous.heading) > 14 || apart(view.heading, plan(bearing)) > 3)
      smooth = false;
    previous = view;
  }
  check('north is crossed the short way, in small steps', smooth);

  await s.face(90);
  const still = await s.settle({ heading: [plan(90), 3], still: true }, 'to rest facing 90°');
  for (const wobble of [91, 89.2, 90.6]) await s.face(wobble);
  check(
    '±1° of jitter does not move the view',
    apart((await s.quiet()).heading, still.heading) < 0.3,
  );

  await s.send('deviceorientation', { alpha: 200, beta: 90, gamma: 0, absolute: false });
  check(
    'a relative alpha is not used as a compass',
    apart((await s.quiet()).heading, still.heading) < 0.3,
  );

  await s.screenAngle(90);
  await s.send('deviceorientationabsolute', { alpha: 90, beta: 0, gamma: -90, absolute: true });
  const landscape = await s.settle({ heading: [plan(0), 3], pitch: [0, 3] }, 'to face 0°, level');
  check(
    'landscape faces where the camera points',
    apart(landscape.heading, plan(0)) < 3,
    `${landscape.heading.toFixed(1)}°`,
  );
  check(
    'landscape, camera level: pitch 0',
    Math.abs(landscape.pitch) < 3,
    `${landscape.pitch.toFixed(1)}°`,
  );
  await s.screenAngle(0);

  const rose = () =>
    s.page.locator('.compass').evaluate((e) => parseFloat(e.style.getPropertyValue('--rose')));
  await s.face(0);
  await s.settle({ heading: [plan(0), 3], still: true }, 'to rest facing 0°');
  const roseNorth = await rose();
  await s.face(90);
  await s.settle({ heading: [plan(90), 3], still: true }, 'to rest facing 90°');
  const roseEast = await rose();
  check(
    'the compass rose turns with the figure in first person',
    apart(roseNorth - roseEast, 90) < 4,
    `${roseNorth.toFixed(0)}° -> ${roseEast.toFixed(0)}°`,
  );

  await s.face(90, 75);
  const shot = await s.settle(
    { pitch: [-15, 1], heading: [plan(90), 1], still: true },
    'to rest facing 90°, 15° down',
  );
  await s.page.locator('.shutter input').setInputFiles(photoFile);
  await s.page.getByLabel('Note').fill('compass-smoke: not stored');
  let meta;
  await s.page.route('**/api/homes/*/photos', async (route) => {
    const request = route.request();
    if (request.method() !== 'POST') return route.continue();
    const body = request.postDataBuffer()?.toString('utf8') ?? '';
    meta = JSON.parse(/name="meta"\r\n\r\n([\s\S]*?)\r\n--/.exec(body)?.[1] ?? 'null');
    const image = { contentType: 'image/webp', width: 320, height: 240, byteSize: 1 };
    const now = new Date().toISOString();
    await route.fulfill({
      status: 201,
      contentType: 'application/json',
      body: JSON.stringify({
        id: 'compass-smoke-not-stored',
        homeId: home.id,
        levelId: meta?.levelId ?? null,
        pose: meta?.pose,
        capturedRoomId: null,
        capturedRoomName: null,
        capturedRoomStatus: 'none',
        room: null,
        levelInModel: true,
        takenAt: meta?.takenAt ?? now,
        note: meta?.note ?? '',
        tags: meta?.tags ?? [],
        requestId: null,
        image,
        thumbnail: image,
        sensors: meta?.sensors ?? null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
        purgeAt: null,
      }),
    });
  });
  await s.button('Save photo').click();
  await s.page.getByText('Photo saved').waitFor({ timeout: TIMEOUT.PHOTO });
  await s.page.unroute('**/api/homes/*/photos');
  const photo = meta ?? {};
  const sensors = photo.sensors ?? {};
  check('the upload carries the pose and a sensor snapshot', Boolean(meta?.pose && meta?.sensors));
  check(
    'its snapshot says the heading was measured',
    sensors.source === 'sensor',
    JSON.stringify(sensors.source),
  );
  check(
    'the snapshot has the raw angles and what was applied',
    sensors.alpha === 270 &&
      sensors.beta === 75 &&
      sensors.absolute === true &&
      sensors.tilt === true &&
      sensors.declination === declination &&
      typeof sensors.calibrationOffset === 'number' &&
      sensors.screenAngle === 0,
  );
  check(
    "the stored pose is the sensors' view",
    Math.abs(deg(photo.pose.pitch) - shot.pitch) < 1 &&
      apart(-deg(photo.pose.yaw), shot.heading) < 1,
    `pitch ${deg(photo.pose.pitch).toFixed(1)}°`,
  );
  check(
    'nothing in the snapshot says where the phone is',
    !/lat|lon|coord|position|gps/i.test(Object.keys(sensors).join(' ')),
  );
  await s.button('Done').click();

  await s.face(90, 75);
  const before = await s.settle({ heading: [plan(90), 3], still: true }, 'to rest facing 90°');
  await s.drag(35, 0);
  await s.drag(0, -120);
  await s.drag(-80, 90);
  const after = await s.quiet();
  check(
    'Sensor mode: mocked drags change neither yaw nor pitch',
    apart(after.heading, before.heading) < 0.3 && Math.abs(after.pitch - before.pitch) < 0.3,
    `${before.heading.toFixed(1)}° -> ${after.heading.toFixed(1)}°`,
  );
  check('and no offset appears', !/offset/.test(await s.page.locator('.walk-bar').innerText()));
  const pad = await s.page.getByRole('application', { name: 'Movement pad' }).boundingBox();
  const cx = pad.x + pad.width / 2;
  const cy = pad.y + pad.height / 2;
  await s.page.mouse.move(cx, cy);
  await s.page.mouse.down();
  await s.page.mouse.move(cx + 44, cy, { steps: 3 });
  const stepped = await s.settle({ from: [before.x, before.z, 0.3] }, 'to sidestep 0.3 m');
  await s.page.mouse.up();
  check(
    "Sensor mode: the pad's right sidesteps and does not turn",
    Math.hypot(stepped.x - before.x, stepped.z - before.z) > 0.3 &&
      apart(stepped.heading, before.heading) < 1,
    `moved ${Math.hypot(stepped.x - before.x, stepped.z - before.z).toFixed(2)} m`,
  );
  await s.page.screenshot({ path: out, timeout: TIMEOUT.SHOT });

  await s.hold(90);
  await s.page.reload({ waitUntil: 'networkidle', timeout: TIMEOUT.PAGE });
  await s.hud.waitFor({ timeout: TIMEOUT.PAGE });
  const restored = await s.settle(
    { mode: 'sensors', heading: [plan(90), 3] },
    'in Sensor mode, facing 90°',
  );
  await s.release();
  check(
    'after a reload Sensor mode is back on and follows the phone',
    restored.mode === 'sensors' && apart(restored.heading, plan(90)) < 3,
    `${restored.mode}, ${restored.heading.toFixed(1)}°`,
  );
  await s.openOptions();
  await s.mode(/Manual/).click();
  const manual = await s.settle({ mode: 'manual', still: true }, 'in Manual mode');
  await s.face(250, 40);
  const unmoved = await s.quiet();
  check(
    'back in Manual mode the phone no longer moves the view',
    apart(unmoved.heading, manual.heading) < 0.3 && Math.abs(unmoved.pitch - manual.pitch) < 0.3,
  );
  await s.context.close();
}

async function ios(browser, home) {
  console.log('--- iOS path: permission from a tap, webkitCompassHeading');
  const north = home.building.northBearing?.value ?? 0;
  const declination = home.building.magneticDeclination?.value ?? 0;
  const plan = (bearing) => bearing + declination + north;
  const s = await open(browser, () => {
    window.__asked = 0;
    window.__answer = 'denied';
    DeviceOrientationEvent.requestPermission = () => {
      window.__asked++;
      return Promise.resolve(window.__answer);
    };
  });
  check(
    'no permission is requested before a tap',
    (await s.page.evaluate(() => window.__asked)) === 0,
  );
  await s.mode(/Sensors/).click();
  await until(
    s.page,
    'the refusal to be reported',
    () => /did not allow/.test(document.querySelector('.walk-bar .walk-notice')?.textContent ?? ''),
    null,
    { timeout: TIMEOUT.REACTS },
  ).catch(() => {});
  const notice = await s.page
    .locator('.walk-bar .walk-notice')
    .innerText()
    .catch(() => '');
  check(
    'a refusal is reported and the view stays in Manual mode',
    /did not allow/.test(notice) && (await s.read()).mode === 'manual',
    notice,
  );
  await s.drag(0, -70);
  const manual = await s.settle({ pitch: [20, 1] }, 'to look up 20°');
  check(
    'after a refusal, looking up by hand still works',
    Math.abs(manual.pitch - 20) < 1,
    `${manual.pitch.toFixed(1)}°`,
  );

  await s.page.evaluate(() => {
    window.__answer = 'granted';
  });
  await s.mode(/Sensors/).click();
  const granted = await s.settle({ mode: 'sensors' }, 'in Sensor mode');
  check(
    'a granted permission switches Sensor mode on',
    (await s.page.evaluate(() => window.__asked)) === 2 && granted.mode === 'sensors',
  );
  const safari = (heading, beta = 90) => ({
    alpha: 42,
    beta,
    gamma: 0,
    absolute: false,
    webkitCompassHeading: heading,
    webkitCompassAccuracy: 15,
  });
  await s.stream('deviceorientation', safari(120, 70));
  const view = await s.settle(
    { heading: [plan(120), 3], pitch: [-20, 3] },
    'to face 120°, 20° down',
  );
  await s.unstream();
  check(
    'the Safari heading turns the figure',
    apart(view.heading, plan(120)) < 3,
    `${view.heading.toFixed(1)}°`,
  );
  check('and its tilt sets the pitch', Math.abs(view.pitch + 20) < 3, `${view.pitch.toFixed(1)}°`);
  check('the accuracy is shown', (await s.page.locator('.walk-bar').innerText()).includes('±15°'));
  await s.screenAngle(90);
  await s.send('deviceorientation', {
    alpha: 42,
    beta: 0,
    gamma: -90,
    absolute: false,
    webkitCompassHeading: 120,
    webkitCompassAccuracy: 15,
  });
  const landscape = await s.settle({ heading: [plan(210), 3] }, 'to face 210°');
  check(
    'landscape: the Safari heading is corrected by the screen angle',
    apart(landscape.heading, plan(210)) < 3,
    `${landscape.heading.toFixed(1)}°`,
  );
  await s.page.screenshot({ path: out.replace(/\.png$/, '-ios.png'), timeout: TIMEOUT.SHOT });

  await s.mode(/Manual/).click();
  await s.mode(/Sensors/).click();
  await until(
    s.page,
    'the fallback to Manual without sensor data',
    () =>
      /No motion sensor data/.test(
        document.querySelector('.walk-bar .walk-notice')?.textContent ?? '',
      ),
    null,
    { timeout: TIMEOUT.REACTS },
  ).catch((error) => console.log(`      (${error.message})`));
  const fallen = await s.settle({ mode: 'manual' }, 'back in Manual mode');
  const silent = await s.page
    .locator('.walk-bar .walk-notice')
    .innerText()
    .catch(() => '');
  check(
    'without sensor data it falls back to Manual and says so',
    fallen.mode === 'manual' && /No motion sensor data/.test(silent),
    silent,
  );
  await s.context.close();
}

const browser = await chromium.launch({
  args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
try {
  const api = async (pathname) => {
    const response = await fetch(base + pathname, { redirect: 'manual', headers: auth });
    if (!response.ok) throw new Error(`GET ${pathname}: HTTP ${response.status}`);
    return response.json();
  };
  const homes = await api('/api/homes');
  const home = await api(`/api/homes/${homes.items[0].id}`);
  await android(browser, home);
  await ios(browser, home);
  check(
    'no console or page errors',
    errors.length === 0,
    errors.slice(0, 5).map(redact).join(' | '),
  );
  console.log(`screenshots ${out} (and -tilt-up, -ios)`);
} catch (error) {
  console.error(`FAILED: ${redact(error.message)}`);
  failures.push('the run itself');
} finally {
  await browser.close();
}
console.log(failures.length ? `FAILED: ${failures.join('; ')}` : 'compass smoke test passed');
process.exit(failures.length ? 1 : 0);
