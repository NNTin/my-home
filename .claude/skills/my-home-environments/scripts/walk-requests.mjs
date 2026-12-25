import { drawnOver } from './full-sheet.mjs';
import { answeredInfrastructure } from './infrastructure.mjs';
import { loadingScreenGone, SCENE } from './scene.mjs';
import { TIMEOUT } from './timeouts.mjs';
import { until, WALK_HUD } from './waits.mjs';

const HELD = [
  { held: 'upright', viewport: { width: 390, height: 844 } },
  { held: 'held across', viewport: { width: 844, height: 390 } },
];

const REASONS = [
  'How far is the window from the east wall? A photo straight at the wall, with the corner in it.',
  'Is the door hinged on the left or on the right, and does it open into the room?',
  'The height of the shelf above the desk: a photo from the side, with the floor in the picture.',
  'Which way do the floor boards run in here, and where does the threshold lie?',
  'The radiator under the window: how wide is it, and how far does it stand off the wall?',
  'The lamp above the table: where on the ceiling does it hang?',
];

export const requestFixtures = (homeId) =>
  REASONS.map((reason, index) => ({
    id: `smoke-request-${index + 1}`,
    homeId,
    levelId: null,
    roomId: null,
    roomName: null,
    position: null,
    yaw: null,
    pitch: null,
    reason,
    requester: 'agent',
    subject: null,
    status: 'open',
    closedAt: null,
    photoIds: [],
    createdAt: '2026-06-01T09:00:00.000Z',
    updatedAt: '2026-06-01T09:00:00.000Z',
    deletedAt: null,
    purgeAt: null,
  }));

export const overlaps = (a, b) =>
  a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;

export const coveredBy = (surface, controls) =>
  controls.filter((control) => overlaps(surface, control)).map(({ name }) => name);

export const onScreen = (screen, box) =>
  box.right > box.left &&
  box.bottom > box.top &&
  box.left >= -1 &&
  box.top >= -1 &&
  box.right <= screen.width + 1 &&
  box.bottom <= screen.height + 1;

export const inside = (outer, box) =>
  box.left >= outer.left - 1 &&
  box.right <= outer.right + 1 &&
  box.top >= outer.top - 1 &&
  box.bottom <= outer.bottom + 1;

export function readWalkSurface(selector) {
  const CONTROLS = [
    ['the movement pad', '.walk-controls .joystick'],
    ['Overview', '.walk-actions > sakuga-icon-button'],
    ['Requests', '.walk-requests-trigger'],
    ['the shutter', '.walk-actions > .shutter'],
    ['Orbit', '.walk-navigation > sakuga-button:first-child'],
    ['Walk options', '.walk-options-toggle'],
  ];
  const frame = ({ left, top, right, bottom }) => ({ left, top, right, bottom });
  const boxOf = (query) => {
    const element = document.querySelector(query);
    return element ? frame(element.getBoundingClientRect()) : null;
  };
  const surface = document.querySelector(selector);
  const box = surface.getBoundingClientRect();
  const named = (element) =>
    [element.localName, ...element.classList].join('.') +
    (element.textContent.trim() ? ` "${element.textContent.trim().slice(0, 20)}"` : '');

  const idleToast = (element) =>
    element.localName === 'sakuga-toast' && !element.shadowRoot?.querySelector('.toast.on');

  const force = document.createElement('style');
  force.textContent = '.viewer, .viewer * { pointer-events: auto !important }';
  document.head.append(force);
  const samples = [];
  const columns = 8;
  const rows = 8;
  for (let row = 0; row < rows; row++)
    for (let column = 0; column < columns; column++) {
      const x = box.left + ((column + 0.5) * box.width) / columns;
      const y = box.top + ((row + 0.5) * box.height) / rows;
      const hit = document.elementsFromPoint(x, y).find((element) => !idleToast(element));
      samples.push({ over: !hit || surface.contains(hit) ? null : named(hit) });
    }
  force.remove();

  const controls = CONTROLS.flatMap(([name, query]) => {
    const control = boxOf(query);
    return control && control.right > control.left ? [{ name, ...control }] : [];
  });
  return {
    screen: { width: window.innerWidth, height: window.innerHeight },
    surface: frame(box),
    samples,
    controls,
    title: surface.querySelector('.walk-requests-head strong')?.textContent ?? null,
    close: boxOf('.walk-requests-head sakuga-icon-button'),
    badge: boxOf('.walk-requests-count'),
    count: document.querySelector('.walk-requests-count')?.getAttribute('count') ?? null,
    scrolls: surface.scrollHeight > surface.clientHeight + 1,
  };
}

const REQUESTS = /^\/api\/homes\/([^/]+)\/photo-requests$/;

const quiet = (wait) => wait.catch((error) => console.log(`      (${error.message})`));

async function turned(page, held, viewport) {
  await page.setViewportSize(viewport);
  await quiet(
    until(
      page,
      `the walk HUD ${held}`,
      ([width, across]) =>
        window.innerWidth === width &&
        (document.querySelector('.viewer.mobile.landscape') !== null) === across,
      [viewport.width, viewport.width > viewport.height],
      { timeout: TIMEOUT.REACTS },
    ),
  );
}

const atRest = (page, selector) =>
  quiet(
    until(
      page,
      `${selector} to come to rest`,
      (query) => {
        const element = document.querySelector(query);
        if (!element) return false;
        const { transform } = window.getComputedStyle(element);
        return transform === 'none' || transform === 'matrix(1, 0, 0, 1, 0, 0)';
      },
      selector,
      { timeout: TIMEOUT.REACTS },
    ),
  );

export async function walkEntryChecks(page, check, { sheet, furniture }) {
  await page.getByRole('button', { name: 'Walk and take photos' }).tap();
  await page.locator(WALK_HUD).waitFor({ timeout: TIMEOUT.ANSWER });
  check(
    'walking hides the top bar and the sheet',
    (await page.locator('.topbar').count()) === 0 && (await sheet.count()) === 0,
  );
  check('the movement pad is there', await page.locator('.joystick').isVisible());
  await page.getByRole('button', { name: /Exit/ }).tap();
  await sheet.waitFor({ timeout: TIMEOUT.ANSWER });
  check(
    'leaving walk mode brings the panel back',
    /sheet-half/.test(await sheet.getAttribute('class')) && (await furniture.isVisible()),
  );
}

export async function walkRequestsChecks(context, check, { base, host, homeId, redact }) {
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    const asked = url.host === host && REQUESTS.exec(url.pathname);
    if (answeredInfrastructure(route, host)) return undefined;
    if (!asked || route.request().method() !== 'GET') return route.fallback();
    const home = decodeURIComponent(asked[1]);
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ items: requestFixtures(home) }),
    });
  });
  const query = new URLSearchParams({ walk: 'first', hints: 'off', quality: 'fast' });
  if (homeId) query.set('home', homeId);
  const count = REASONS.length;
  const hud = page.locator(WALK_HUD);
  const list = page.getByRole('region', { name: 'Photo requests', exact: true });
  const options = page.getByRole('region', { name: 'Walk options', exact: true });
  const trigger = page.getByRole('button', { name: `Requests (${count})`, exact: true });
  const shows = (locator) =>
    locator.waitFor({ timeout: TIMEOUT.REACTS }).then(
      () => true,
      () => false,
    );
  const gone = (locator) =>
    locator.waitFor({ state: 'detached', timeout: TIMEOUT.REACTS }).then(
      () => true,
      () => false,
    );
  try {
    await page.goto(new URL(`/?${query}`, base).href, {
      waitUntil: 'networkidle',
      timeout: TIMEOUT.PAGE,
    });
    await page.waitForSelector(SCENE, { timeout: TIMEOUT.APPEARS });
    await loadingScreenGone(page, TIMEOUT.PAGE);
    await hud.waitFor({ timeout: TIMEOUT.ANSWER });
    for (const { held, viewport } of HELD) {
      await turned(page, held, viewport);
      check(
        `${held}: Walk offers the Requests list with its count on the button`,
        await shows(trigger),
      );
      await trigger.tap({ timeout: TIMEOUT.REACTS });
      await shows(list);
      const open = await page.evaluate(readWalkSurface, '.walk-requests');
      check(
        `${held}: the Requests button carries a badge with the count`,
        open.badge !== null && onScreen(open.screen, open.badge) && open.count === String(count),
        `count ${open.count}`,
      );
      check(
        `${held}: the Requests list has a title with the count`,
        open.title === `Photo requests (${count})`,
        String(open.title),
      );
      const covered = coveredBy(open.surface, open.controls);
      check(
        `${held}: the Requests list covers no control of Walk`,
        open.controls.length === 6 && covered.length === 0,
        covered.length > 0 ? covered.join(' | ') : `${open.controls.length} controls`,
      );
      const over = drawnOver(open.samples);
      check(
        `${held}: nothing is drawn over the Requests list`,
        over.length === 0,
        over.slice(0, 3).join(' | '),
      );
      check(
        `${held}: the Requests list and its close control are on the screen`,
        onScreen(open.screen, open.surface) &&
          open.close !== null &&
          inside(open.surface, open.close),
        `${Math.round(open.surface.left)},${Math.round(open.surface.top)} to ${Math.round(open.surface.right)},${Math.round(open.surface.bottom)}`,
      );
      await page.locator('.walk-requests').evaluate((element) => {
        element.scrollTop = element.scrollHeight;
      });
      const scrolled = await page.evaluate(readWalkSurface, '.walk-requests');
      check(
        `${held}: the close control stays in reach when the Requests list is scrolled`,
        scrolled.close !== null && inside(scrolled.surface, scrolled.close),
        scrolled.scrolls ? 'the list scrolls' : 'the list fits',
      );
      await page
        .getByRole('button', { name: 'Close photo requests', exact: true })
        .tap({ timeout: TIMEOUT.REACTS });
      check(
        `${held}: the close control closes the Requests list and leaves the pad`,
        (await gone(list)) && (await page.locator('.joystick').isVisible()),
      );
      await trigger.tap({ timeout: TIMEOUT.REACTS });
      await shows(list);
      await page.keyboard.press('Escape');
      check(
        `${held}: Escape closes the Requests list and stays in Walk`,
        (await gone(list)) && (await hud.count()) === 1,
      );

      await page
        .getByRole('button', { name: 'Walk options', exact: true })
        .tap({ timeout: TIMEOUT.REACTS });
      await shows(options);
      await atRest(page, '.walk-options');
      const panel = await page.evaluate(readWalkSurface, '.walk-options');
      const pad = panel.controls.filter(({ name }) => name === 'the movement pad');
      check(
        `${held}: the movement pad is clear of the Walk options`,
        pad.length === 1 && coveredBy(panel.surface, pad).length === 0,
      );
      await page.keyboard.press('Escape');
      check(
        `${held}: Escape closes the Walk options and stays in Walk`,
        (await gone(options)) && (await hud.count()) === 1,
      );
    }
    await page.keyboard.press('Escape');
    check('Escape leaves Walk once nothing of it is open', await gone(hud));
    check(
      'Walk with the Requests list: no page errors',
      errors.length === 0,
      errors.slice(0, 3).map(redact).join(' | '),
    );
  } finally {
    await page.close();
  }
}
