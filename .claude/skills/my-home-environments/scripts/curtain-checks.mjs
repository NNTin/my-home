import { answeredInfrastructure } from './infrastructure.mjs';
import { loadingScreenGone, SCENE } from './scene.mjs';
import { mobilePage, recordState } from './smoke-page.mjs';
import { TIMEOUT } from './timeouts.mjs';
import { curtainsStill, until } from './waits.mjs';

export const CURTAIN_WINDOW = 'window-souterrain-living-room-south';

const DEVICE = {
  phone: {
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    deviceScaleFactor: 2,
  },
  desktop: { viewport: { width: 1440, height: 900 } },
};

const labelIs = (page, wanted) =>
  until(
    page,
    `the curtain slider to say "${wanted}"`,
    (label) =>
      [...document.querySelectorAll('sakuga-slider[label^="Curtain"]')].some(
        (slider) => slider.getAttribute('label') === label,
      ),
    `Curtain, ${wanted}`,
    { timeout: TIMEOUT.REACTS },
  ).then(
    () => true,
    () => false,
  );

const point = (text) => text.split(',').map(Number);

async function dragHalfway(page, context, device) {
  const canvas = page.locator(SCENE).first();
  const shown = await until(
    page,
    'the selected curtain on the canvas, resting open',
    (scene) => {
      const aim = document.querySelector(scene)?.dataset;
      return Boolean(aim?.curtain) && aim?.curtainAt === '0';
    },
    SCENE,
    { timeout: TIMEOUT.REACTS },
  ).then(
    () => canvas.getAttribute('data-curtain'),
    () => null,
  );
  const box = await canvas.boundingBox();
  if (!shown || !box) return false;
  await canvas.evaluate((element, aimed) => {
    element.dataset.curtainAimed = aimed;
  }, shown);
  const [open, closed, press] = shown.split(' ').map(point);
  const from = [box.x + press[0], box.y + press[1]];
  const to = [from[0] + (closed[0] - open[0]) / 2, from[1] + (closed[1] - open[1]) / 2];
  const steps = 8;
  const at = (k) => from.map((v, i) => Math.round(v + ((to[i] - v) * k) / steps));
  if (device === 'phone') {
    const finger = await context.newCDPSession(page);
    const touch = (type, [x, y]) =>
      finger.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: type === 'touchEnd' ? [] : [{ x, y }],
      });
    await touch('touchStart', at(0));
    for (let k = 1; k <= steps; k++) await touch('touchMove', at(k));
    await touch('touchEnd', at(steps));
  } else {
    await page.mouse.move(...at(0));
    await page.mouse.down();
    for (let k = 1; k <= steps; k++) await page.mouse.move(...at(k));
    await page.mouse.up();
  }
  return true;
}

export async function curtainChecks(browser, { device, base, host, homeId, token, time, check }) {
  const where = `the curtain on a ${device}`;
  const context = await browser.newContext(DEVICE[device]);
  const writes = [];
  await context.route('**/*', (route) => {
    const request = route.request();
    if (new URL(request.url()).host !== host) return route.continue();
    if (answeredInfrastructure(route, host)) return;
    if (!['GET', 'HEAD'].includes(request.method())) {
      writes.push(`${request.method()} ${new URL(request.url()).pathname}`);
      return route.abort();
    }
    return route.continue({ headers: { ...request.headers(), authorization: `Bearer ${token}` } });
  });
  const page = await mobilePage(context, time);
  const errors = [];
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  try {
    const url = new URL('/', base);
    if (homeId) url.searchParams.set('home', homeId);
    url.searchParams.set('focus', CURTAIN_WINDOW);
    url.searchParams.set('hints', 'off');
    await page.goto(url.href, { waitUntil: 'networkidle', timeout: TIMEOUT.PAGE });
    if (new URL(page.url()).host !== host)
      throw new Error('ended on another host (login redirect?)');
    await page.waitForSelector(SCENE, { timeout: TIMEOUT.APPEARS });
    await loadingScreenGone(page, TIMEOUT.PAGE);
    const chip = device === 'phone' ? '.piece-toolbar .piece-toolbar-row' : '.piece-chip';
    const slider = page.locator(`${chip} sakuga-slider[label^="Curtain"]`).first();
    const shown = await slider.waitFor({ timeout: TIMEOUT.APPEARS }).then(
      () => true,
      () => false,
    );
    check(`${where}: ?focus= selects the south window and shows its Curtain slider`, shown);
    if (!shown) return;
    check(`${where}: the slider starts from the seed, open`, await labelIs(page, 'Open'));

    const input = slider.locator('input');
    await input.focus();
    await page.keyboard.press('End');
    check(`${where}: End slides it closed`, await labelIs(page, 'Closed'));
    check(
      `${where}: and the panels come to rest`,
      await curtainsStill(page).then(
        () => true,
        () => false,
      ),
    );
    await page.keyboard.press('Home');
    check(`${where}: Home slides it open again`, await labelIs(page, 'Open'));
    await curtainsStill(page).catch(() => {});

    const slid = await dragHalfway(page, context, device);
    const half = await until(
      page,
      'the curtain slider to say about half closed',
      () =>
        [...document.querySelectorAll('sakuga-slider[label^="Curtain"]')].some((slider) =>
          /^Curtain, (4[0-9]|5[0-9]|60)% closed$/.test(slider.getAttribute('label') ?? ''),
        ),
      null,
      { timeout: TIMEOUT.REACTS },
    ).then(
      () => true,
      () => false,
    );
    const rested = await curtainsStill(page).then(
      () => true,
      () => false,
    );
    const after = await page.evaluate(
      (scene) => ({
        press: document.querySelector(scene)?.dataset.curtainPress ?? 'no press reached the canvas',
        label:
          document.querySelector('sakuga-slider[label^="Curtain"]')?.getAttribute('label') ?? '',
      }),
      SCENE,
    );
    check(
      `${where}: a drag of the selected panel along its rod half closes it, and the slider shows it`,
      slid && half && rested,
      slid
        ? `the press: ${after.press}; the slider: "${after.label}"; ${rested ? 'at rest' : 'still moving'}`
        : 'no data-curtain on the canvas',
    );

    if (device === 'desktop') {
      const states = await recordState(page, 'curtains');
      await input.blur();
      await page.keyboard.press('c');
      const closed = await labelIs(page, 'Closed');
      const rested = await curtainsStill(page).then(
        () => true,
        () => false,
      );
      const seen = await states();
      check(
        `${where}: C closes it with a spring, moving and then still`,
        closed && rested && seen.includes('moving') && seen.at(-1) === 'still',
        seen.join(' '),
      );
      await page.reload({ waitUntil: 'networkidle', timeout: TIMEOUT.PAGE });
      await slider.waitFor({ timeout: TIMEOUT.APPEARS }).catch(() => {});
      check(`${where}: a reload shows the seed's value again`, await labelIs(page, 'Open'));
    }
    check(`${where}: nothing was written`, writes.length === 0, writes.join(', '));
    check(`${where}: no page errors`, errors.length === 0, errors.slice(0, 3).join(' | '));
  } finally {
    await context.close();
  }
}
