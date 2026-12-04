import { answeredInfrastructure } from './infrastructure.mjs';
import { siteBase } from './site-base.mjs';
import { recordCheck, selectParts, stopwatch } from './parts.mjs';
import { loadingScreenGone, missedTouches, SCENE } from './scene.mjs';
import { TIMEOUT } from './timeouts.mjs';
import { chunkLoaded, reacted, settled, until } from './waits.mjs';
import { launch } from './browser.mjs';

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

const MOUNTED_TYPES = {
  'kitchen.base-cabinet': { kind: 'furniture', mounting: /^Stands on the floor\.$/ },
  'kitchen.wall-cabinet': { kind: 'furniture', mounting: /^Hangs on a wall, its bottom 133\.0 cm/ },
  'kitchen.wall-shelf': { kind: 'furniture', mounting: /^Hangs on a wall, its bottom 152\.0 cm/ },
  'kitchen.tall-cabinet': { kind: 'furniture', mounting: /^Stands on the floor\.$/ },
  'appliance.fridge-freezer': {
    kind: 'furniture',
    mounting: /^Stands on the floor\.$/,
  },
  'appliance.microwave': { kind: 'furniture', mounting: /^Stands on a worktop, 90\.0 cm/ },
  'furniture.shoe-cabinet': { kind: 'furniture', mounting: /^Stands on the floor\.$/ },
  'furniture.storage-shelf': {
    kind: 'furniture',
    mounting: /^Stands on the floor\.$/,
  },
  'fixture.downlight': { kind: 'fixtures', mounting: /^Fixed to the ceiling\.$/ },
  'fixture.radiator': { kind: 'fixtures', mounting: /^Hangs on a wall, its bottom 10\.0 cm/ },
};

const TOUCH = 44;
const CARD = '[data-type-id]:is(a, sakuga-card)';
const RGB_LIGHT = {
  id: 'furniture.hutch',
  hex: 'LED strip colour, hex',
  picked: '#ff2a6d',
};
const PIECE = '/catalog/furniture/furniture.bed';
const SCREENS = [
  { label: 'desktop', viewport: { width: 1440, height: 900 } },
  {
    label: 'phone',
    viewport: { width: 390, height: 844 },
    across: { width: 844, height: 390 },
    hasTouch: true,
    isMobile: true,
    deviceScaleFactor: 2,
  },
];

const comes = (wait) =>
  wait.then(
    () => true,
    () => false,
  );

const scrolledTo = (page, y) =>
  until(
    page,
    `the page to rest scrolled to ${y} px`,
    (top) => {
      const most = document.scrollingElement.scrollHeight - window.innerHeight;
      return Math.abs(window.scrollY - Math.max(0, Math.min(top, most))) < 1;
    },
    y,
    { timeout: TIMEOUT.REACTS },
  );

async function laidOut(page, { width }) {
  await until(page, `the page to lay out ${width} px wide`, (w) => window.innerWidth === w, width, {
    timeout: TIMEOUT.REACTS,
  });
  await reacted(page);
}

const restedForShot = (page) =>
  settled(page).catch((error) => console.log(`warning: ${redact(error.message)}`));

async function whatThePageShows(page, errors, failed) {
  const shown = await page
    .evaluate(
      (scene) => ({
        text: document.body.innerText.replace(/\s+/g, ' ').trim().slice(0, 160),
        canvases: document.querySelectorAll(scene).length,
        views: document.querySelectorAll('.piece-views').length,
        states: Object.fromEntries(
          [...document.documentElement.attributes]
            .filter(({ name }) => name.startsWith('data-app-'))
            .map(({ name, value }) => [name.slice('data-app-'.length), value]),
        ),
      }),
      SCENE,
    )
    .then(
      (read) => JSON.stringify(read),
      (error) => `unreadable (${error.message.split('\n')[0]})`,
    );
  const list = (items) => items.slice(0, 5).map(redact).join(' | ') || 'none';
  return `the page shows ${shown}; errors: ${list(errors)}; failed requests: ${list(failed)}`;
}

const viewSwitch = (p, name) =>
  p
    .getByRole('radio', { name, exact: true })
    .or(p.getByRole('button', { name, exact: true }))
    .first();

async function smoke(out, homeId) {
  const base = siteBase();
  const host = new URL(base).host;
  const query = homeId ? `?home=${encodeURIComponent(homeId)}` : '';
  const at = (p) => new URL(`${p}${query}`, base).href;
  const browser = await launch();
  const blocked = [];
  const faked = [];
  const lap = stopwatch();
  try {
    const sharded = Boolean(process.env.SMOKE_SHARD);
    const listed = sharded ? await listTypes(browser, host, at('/catalog')) : [];
    const parts = sharded
      ? selectParts(
          'catalog',
          SCREENS.flatMap(({ label }) => [
            `${label}/catalogue`,
            ...listed.map((id) => `${label}/piece/${id}`),
          ]),
        )
      : null;
    const runs = (part) => !parts || parts.has(part);
    for (const { label, viewport, across, ...device } of SCREENS) {
      const open = async ({ fake } = {}) => {
        const context = await browser.newContext({ viewport, ...device });
        await context.route('**/*', (route) => {
          const request = route.request();
          const url = new URL(request.url());
          if (url.host !== host) return route.continue();
          if (answeredInfrastructure(route, host)) return;
          const method = request.method();
          if (method !== 'GET' && method !== 'HEAD') {
            const answer = fake?.(method, url.pathname, request.postData());
            if (answer) {
              faked.push(`${method} ${url.pathname}`);
              if (answer.status >= 400) browser.answeredWithFailure(request.url());
              return route.fulfill(answer);
            }
            blocked.push(`${method} ${url.pathname}`);
            return route.abort();
          }
          return route.continue({
            headers: { ...request.headers(), authorization: `Bearer ${token}` },
          });
        });
        const page = await context.newPage();
        page.on('response', (response) => {
          const url = new URL(response.url());
          if (url.host === host && response.status() >= 500) {
            console.log(
              `server  ${label}: ${response.status()} ${response.request().resourceType()} ${redact(url.pathname)}`,
            );
          }
        });
        const errors = [];
        const failed = [];
        page.on('requestfailed', (request) => {
          const url = new URL(request.url());
          if (url.host === host && request.method() === 'GET')
            failed.push(`${url.pathname} ${request.failure()?.errorText ?? 'failed'}`);
        });
        page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
        page.on('console', (message) => {
          if (message.type() === 'error') errors.push(`console: ${message.text()}`);
        });
        const waiting = new Set();
        page.on('request', (request) => waiting.add(request));
        for (const over of ['requestfinished', 'requestfailed'])
          page.on(over, (request) => waiting.delete(request));
        const goto = page.goto.bind(page);
        page.goto = (url, options) =>
          goto(url, options).catch((error) => {
            const unanswered = [...waiting]
              .slice(0, 5)
              .map((r) => `${r.resourceType()} ${redact(new URL(r.url()).pathname)}`);
            throw new Error(
              `${label}: ${error.message.split('\n')[0]} Opening ${redact(new URL(url).pathname)}, ` +
                `unanswered: ${unanswered.join(', ') || 'nothing (the page kept asking)'}`,
            );
          });
        return { context, page, errors, failed };
      };
      const press = (locator) => (device.hasTouch ? locator.tap() : locator.click());
      const path = (page) => new URL(page.url()).pathname;
      const shows = (locator) =>
        locator.waitFor({ timeout: TIMEOUT.PAGE }).then(
          () => true,
          () => false,
        );
      const onHost = (page) => {
        if (new URL(page.url()).host !== host)
          throw new Error('ended on another host (login redirect?)');
      };

      if (runs(`${label}/catalogue`)) {
        {
          const { context: focusContext, page: focused, errors: focusErrors } = await open();
          await focused.goto(at('/'), { waitUntil: 'domcontentloaded', timeout: TIMEOUT.PAGE });
          onHost(focused);
          const shown = await focused.evaluate(async (id) => {
            const homes = (await (await fetch('/api/homes')).json()).items;
            const home = id ?? homes[0]?.id;
            const model = await (await fetch(`/api/homes/${encodeURIComponent(home)}`)).json();
            const opening = model.openings.find((o) => o.type === 'window') ?? model.openings[0];
            return { home, id: opening.id, name: opening.name, typeId: opening.typeId };
          }, homeId ?? null);
          const focusUrl = new URL('/', base);
          focusUrl.searchParams.set('home', shown.home);
          focusUrl.searchParams.set('focus', shown.id);
          focusUrl.searchParams.set('hints', 'off');
          await focused.goto(focusUrl.href, { waitUntil: 'networkidle', timeout: TIMEOUT.PAGE });
          await focused.waitForSelector(SCENE, { timeout: TIMEOUT.APPEARS });
          const chip = device.hasTouch
            ? focused.locator('.piece-toolbar')
            : focused.getByRole('region', { name: 'Furniture' }).getByLabel('Selected piece');
          await chip.waitFor({ timeout: TIMEOUT.APPEARS }).catch(() => {});
          check(
            `${label}: ?focus= selects ${shown.id} and its chip shows its name`,
            (await chip.count()) === 1 && (await chip.textContent()).includes(shown.name),
          );
          const link = chip.getByRole('link', { name: /Open piece page/ });
          check(
            `${label}: the chip links its piece page`,
            (await link.count()) === 1 &&
              (await link.getAttribute('href')).startsWith(`/catalog/openings/${shown.typeId}?`),
          );
          check(
            `${label}: the focused opening is in view`,
            await focused.evaluate((scene) => document.querySelector(scene)?.width > 0, SCENE),
          );
          await restedForShot(focused);
          const shot = out.replace(/\.png$/, `-focus${device.hasTouch ? '-phone' : ''}.png`);
          await focused
            .screenshot({ path: shot, timeout: TIMEOUT.PAGE })
            .then(() => console.log(`screenshot ${shot}`))
            .catch((error) => console.log(`no focus screenshot: ${redact(error.message)}`));
          focusUrl.searchParams.set('focus', 'catalog-smoke-nope');
          await focused.goto(focusUrl.href, {
            waitUntil: 'domcontentloaded',
            timeout: TIMEOUT.PAGE,
          });
          const alert = focused.getByRole('alert').filter({ hasText: 'Not found in this home' });
          check(
            `${label}: an unknown ?focus= says "Not found in this home"`,
            await alert.waitFor({ timeout: TIMEOUT.APPEARS }).then(
              () => true,
              () => false,
            ),
          );
          check(
            `${label}: no console or page errors with ?focus=`,
            focusErrors.length === 0,
            focusErrors.slice(0, 3).map(redact).join(' | '),
          );
          await focusContext.close();
        }
        lap(`${label}/focus`);

        const { context, page, errors } = await open();
        const viewerUrl = new URL(at('/'));
        viewerUrl.searchParams.set('hints', 'off');
        await page.goto(viewerUrl.href, { waitUntil: 'networkidle', timeout: TIMEOUT.PAGE });
        onHost(page);
        await page.waitForSelector(SCENE, { timeout: TIMEOUT.APPEARS });
        await settled(page).catch(() => {});
        const toolsButton = page.getByRole('button', { name: 'Tools', exact: true });
        if ((await toolsButton.count()) > 0) {
          await (device.hasTouch ? toolsButton.tap() : toolsButton.click());
        }
        const entry = page.getByRole('link', { name: /Catalogue$/ }).first();
        await entry.waitFor({ timeout: TIMEOUT.APPEARS });
        if (device.hasTouch) {
          const box = await entry.boundingBox();
          const missed = await entry.evaluate((e, min) => {
            const owner = e.getRootNode().host ?? e;
            const r = e.getBoundingClientRect();
            const [cx, cy] = [r.x + r.width / 2, r.y + r.height / 2];
            const [w, h] = [Math.max(r.width, min) / 2 - 1, Math.max(r.height, min) / 2 - 1];
            return [
              [cx - w, cy],
              [cx + w, cy],
              [cx, cy - h],
              [cx, cy + h],
              [cx, cy],
            ].filter(([x, y]) => {
              const hit = document.elementFromPoint(
                Math.min(Math.max(x, 0), document.documentElement.clientWidth - 1),
                Math.min(Math.max(y, 0), document.documentElement.clientHeight - 1),
              );
              return !(hit && (hit === owner || owner.contains(hit)));
            }).length;
          }, TOUCH);
          check(
            `${label}: the top bar's Catalogue takes a touch at least ${TOUCH} px across`,
            box && missed === 0,
            box
              ? `${Math.round(box.width)}x${Math.round(box.height)}, ${missed} of 5 points missed`
              : 'not shown',
          );
        }
        await press(entry);
        const heading = page.getByRole('heading', { level: 1, name: 'Catalogue' });
        await heading.waitFor({ timeout: TIMEOUT.APPEARS });
        check(`${label}: the entry opens /catalog`, path(page) === '/catalog', page.url());
        check(`${label}: the viewer is gone`, (await page.locator(SCENE).count()) === 0);

        lap(`${label}/entry`);
        for (const kind of ['Windows & doors', 'Furniture']) {
          check(
            `${label}: "${kind}" is shown`,
            await page.getByRole('heading', { level: 2, name: kind }).isVisible(),
          );
        }
        const cards = page.locator(CARD);
        const total = await cards.count();
        const listed = new Set(
          await cards.evaluateAll((links) => links.map((a) => a.dataset.typeId)),
        );
        const mountedListed = Object.keys(MOUNTED_TYPES).filter((id) => listed.has(id));
        if (mountedListed.length === 0) {
          console.log(`skip  ${label}: this build has no kitchen or fixture types (before #62)`);
        } else {
          check(
            `${label}: every kitchen, corridor and fixture type is listed`,
            mountedListed.length === Object.keys(MOUNTED_TYPES).length,
            Object.keys(MOUNTED_TYPES)
              .filter((id) => !listed.has(id))
              .join(', ') || `${mountedListed.length} types`,
          );
          const fixtures = page.getByRole('region', { name: 'Fixtures' });
          const groups = await fixtures
            .getByRole('heading', { level: 3 })
            .allTextContents()
            .catch(() => []);
          const fixtureCards = await fixtures
            .locator(CARD)
            .evaluateAll((links) => links.map((a) => a.dataset.typeId))
            .catch(() => []);
          check(
            `${label}: "Fixtures" is its own section, by category`,
            (await page.getByRole('heading', { level: 2, name: 'Fixtures' }).isVisible()) &&
              groups.join(',') === 'Heating,Lighting' &&
              fixtureCards.every((id) => id.startsWith('fixture.')) &&
              fixtureCards.length === 2,
            `${groups.join(', ')}; ${fixtureCards.join(', ')}`,
          );
        }
        const gardenListed = [...listed].filter((id) => id.startsWith('garden.'));
        if (gardenListed.length === 0) {
          console.log(`skip  ${label}: this build has no outdoor types`);
        } else {
          const outdoor = page.getByRole('region', { name: 'Outdoor' });
          const outdoorCards = await outdoor
            .locator(CARD)
            .evaluateAll((links) => links.map((a) => a.dataset.typeId))
            .catch(() => []);
          check(
            `${label}: "Outdoor" is its own section with every garden type`,
            (await page.getByRole('heading', { level: 2, name: 'Outdoor' }).isVisible()) &&
              outdoorCards.length === gardenListed.length &&
              outdoorCards.every((id) => id.startsWith('garden.')),
            `${outdoorCards.length} of ${gardenListed.length}`,
          );
        }
        check(`${label}: cards are listed`, total >= 10, `${total}`);
        await page
          .waitForFunction(() => !document.body.textContent.includes('…'), null, {
            timeout: TIMEOUT.ANSWER,
          })
          .catch(() => {});
        const counted = await page.locator('.catalog-uses').allTextContents();
        check(
          `${label}: every card has its number of uses`,
          counted.length === total && counted.every((t) => /^\d+ uses?$/.test(t)),
          counted.slice(0, 4).join(', '),
        );
        const finishCards = page.locator('[data-finish-id]');
        const finishCount = await finishCards.count();
        if (finishCount === 0) console.log(`skip  ${label}: finishes (a build before #112)`);
        else {
          const sources = await finishCards.locator('.finish-source').allTextContents();
          const textured = sources.filter((t) => t.startsWith('Texture:'));
          check(
            `${label}: the finishes are listed, each textured one with a CC0 source`,
            finishCount >= 20 &&
              sources.length === finishCount &&
              textured.length >= 12 &&
              textured.every((t) => t.includes('licence CC0-1.0')) &&
              (await finishCards.locator('.finish-source a').count()) === textured.length,
            `${finishCount} finishes, ${textured.length} textured`,
          );
          const wide = await page.evaluate(
            () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
          );
          check(`${label}: the finishes do not make the page scroll sideways`, !wide);
          const spills = await page.evaluate(
            () =>
              [...document.querySelectorAll('[data-finish-id] .finish')].filter(
                (frame) =>
                  frame.scrollHeight > frame.clientHeight + 1 ||
                  frame.scrollWidth > frame.clientWidth + 1,
              ).length,
          );
          check(`${label}: every finish card holds its text`, spills === 0, `${spills} spill`);
        }
        const bedName = await page
          .locator(`${CARD}[data-type-id="furniture.bed"]`)
          .evaluate((card) => card.getAttribute('aria-label') ?? card.getAttribute('label'));
        check(
          `${label}: a card is named with its uses`,
          /^Bed, \d+ uses?$/.test(bedName ?? ''),
          bedName,
        );
        const firstThumb = page.locator('.catalog-thumb img').first();
        const drawn = await firstThumb
          .waitFor({ timeout: TIMEOUT.APPEARS })
          .then(() => true)
          .catch(() => false);
        check(`${label}: thumbnails are rendered`, drawn);
        if (drawn) {
          const cached = await page.evaluate(async () => {
            const cache = await caches.open('my-home-thumbnails');
            return (await cache.keys()).map((r) => decodeURIComponent(new URL(r.url).pathname));
          });
          check(
            `${label}: thumbnails are kept in the Cache Storage`,
            cached.length > 0 &&
              cached.every((k) => /^\/__thumbnails\/thumb:[a-z.-]+:[0-9a-f]{8}$/.test(k)),
            `${cached.length} entries, e.g. ${cached[0] ?? '-'}`,
          );
        }

        lap(`${label}/kinds`);
        const search = page.getByRole('searchbox', { name: 'Search the catalogue' });
        await search.fill('casement');
        await until(
          page,
          'the search to leave one card',
          (card) => document.querySelectorAll(card).length === 1,
          CARD,
          { timeout: TIMEOUT.REACTS },
        ).catch(() => {});
        const found = await cards.evaluateAll((links) => links.map((a) => a.dataset.typeId));
        check(
          `${label}: search filters`,
          found.length === 1 && found[0] === 'window.casement',
          found.join(', '),
        );
        check(
          `${label}: search hides the furniture section`,
          (await page.getByRole('heading', { level: 2, name: 'Furniture' }).count()) === 0,
        );
        await search.fill('');
        await until(
          page,
          `the search to show all ${total} cards`,
          ([card, all]) => document.querySelectorAll(card).length === all,
          [CARD, total],
          { timeout: TIMEOUT.REACTS },
        ).catch(() => {});
        check(`${label}: clearing the search shows everything`, (await cards.count()) === total);

        const unnamed = await page
          .locator('a, button, select, input:not([type=hidden]), textarea')
          .evaluateAll((controls) =>
            controls
              .filter((c) => c.getClientRects().length > 0)
              .filter(
                (c) =>
                  !(
                    c.getAttribute('aria-label') ||
                    c.labels?.[0]?.textContent.trim() ||
                    c.textContent.trim() ||
                    c.title
                  ),
              )
              .map((c) => c.outerHTML.slice(0, 80)),
          );
        check(
          `${label}: every control has a name`,
          unnamed.length === 0,
          unnamed.slice(0, 3).join(' | '),
        );
        if (device.hasTouch) {
          const wide = await page.evaluate(() => document.scrollingElement.scrollWidth);
          check(
            `${label}: nothing scrolls sideways (upright)`,
            wide <= viewport.width,
            `${wide} px`,
          );
          const small = await page.locator(`${CARD}, .page-back, .catalog-search`).evaluateAll(
            (elements, min) =>
              elements
                .map((e) => ({
                  name: e.getAttribute('aria-label') ?? e.getAttribute('label') ?? e.textContent,
                  box: e.getBoundingClientRect(),
                }))
                .filter((e) => e.box.height < min)
                .map((e) => `${e.name.trim()} ${Math.round(e.box.height)} px`),
            TOUCH,
          );
          check(
            `${label}: cards and controls are at least ${TOUCH} px tall`,
            small.length === 0,
            small.join(', '),
          );
          check(
            `${label}: one column`,
            (await page.locator('.catalog-page.mobile').count()) === 1 &&
              new Set(
                await cards.evaluateAll((links) =>
                  links.map((a) => Math.round(a.getBoundingClientRect().x)),
                ),
              ).size === 1,
          );
          await page.evaluate(() => window.scrollTo(0, 600));
          await scrolledTo(page, 600);
          const header = await page.locator('.page-header').boundingBox();
          check(
            'phone: the header with the search stays at the top',
            header !== null && Math.abs(header.y) < 1,
          );
          await page.evaluate(() => window.scrollTo(0, 0));
          await page.screenshot({ path: out.replace(/\.png$/, '-phone.png') });
          await page.setViewportSize(across);
          await laidOut(page, across);
          const acrossWide = await page.evaluate(() => document.scrollingElement.scrollWidth);
          check(
            `${label}: nothing scrolls sideways (across)`,
            acrossWide <= across.width,
            `${acrossWide} px`,
          );
          await page.setViewportSize(viewport);
          await laidOut(page, viewport);
        } else {
          await page.screenshot({ path: out });
        }

        lap(`${label}/search`);
        await press(page.locator(`${CARD}[data-type-id="furniture.bed"]`));
        const opened = await shows(page.getByRole('heading', { level: 1, name: /Bed/ }));
        check(`${label}: a card opens its piece page`, opened && path(page) === PIECE, page.url());
        await page.goBack();
        const backOnCatalog = await shows(heading);
        check(
          `${label}: back returns to /catalog`,
          backOnCatalog && path(page) === '/catalog',
          page.url(),
        );
        await page.goBack();
        const viewerBack = await page
          .waitForSelector(SCENE, { timeout: TIMEOUT.APPEARS })
          .then(() => true)
          .catch(() => false);
        check(
          `${label}: back again returns to the viewer`,
          viewerBack && path(page) === '/',
          page.url(),
        );
        check(
          `${label}: no console or page errors`,
          errors.length === 0,
          errors.slice(0, 5).map(redact).join(' | '),
        );
        await context.close();

        lap(`${label}/card`);
        const deep = await open();
        const response = await deep.page.goto(at(PIECE), {
          waitUntil: 'networkidle',
          timeout: TIMEOUT.PAGE,
        });
        onHost(deep.page);
        check(
          `${label}: the deep link is served`,
          response?.status() === 200,
          `${response?.status()}`,
        );
        const pieceHeading = deep.page.getByRole('heading', { level: 1, name: /Bed/ });
        const loaded = await pieceHeading.waitFor({ timeout: TIMEOUT.APPEARS }).then(
          () => true,
          () => false,
        );
        check(
          `${label}: a deep link to a piece page loads directly`,
          loaded && path(deep.page) === PIECE,
        );
        check(`${label}: its title is the piece`, (await deep.page.title()) === 'Bed · my-home');
        check(
          `${label}: the loading screen goes once the page is in`,
          await loadingScreenGone(deep.page).then(
            () => true,
            () => false,
          ),
        );
        await deep.page.reload({ waitUntil: 'networkidle', timeout: TIMEOUT.PAGE });
        const reloaded = await pieceHeading.waitFor({ timeout: TIMEOUT.APPEARS }).then(
          () => true,
          () => false,
        );
        check(`${label}: a reload keeps the piece page`, reloaded && path(deep.page) === PIECE);
        await press(deep.page.getByRole('link', { name: '← Catalogue' }));
        const backHome = await shows(
          deep.page.getByRole('heading', { level: 1, name: 'Catalogue' }),
        );
        check(
          `${label}: "← Catalogue" keeps the home`,
          backHome && path(deep.page) === '/catalog' && new URL(deep.page.url()).search === query,
          deep.page.url(),
        );
        await deep.page.reload({ waitUntil: 'networkidle', timeout: TIMEOUT.PAGE });
        const again = await deep.page
          .getByRole('heading', { level: 1, name: 'Catalogue' })
          .waitFor({ timeout: TIMEOUT.APPEARS })
          .then(
            () => true,
            () => false,
          );
        check(`${label}: a reload keeps /catalog`, again);
        check(
          `${label}: no console or page errors on the deep link`,
          deep.errors.length === 0,
          deep.errors.slice(0, 5).map(redact).join(' | '),
        );
        await deep.context.close();

        lap(`${label}/deep-link`);
      }
      const pages = await open();
      const p = pages.page;
      await p.goto(at('/catalog'), { waitUntil: 'networkidle', timeout: TIMEOUT.PAGE });
      onHost(p);
      await p.locator(CARD).first().waitFor({ timeout: TIMEOUT.APPEARS });
      const types = await p.locator(CARD).evaluateAll((links) =>
        links.map((a) => ({
          id: a.dataset.typeId,
          href: new URL(a.getAttribute('href'), a.baseURI).pathname,
        })),
      );
      lap(`${label}/piece-list`);
      if (
        sharded &&
        [...new Set(types.map((t) => t.id))].sort().join() !== [...new Set(listed)].sort().join()
      )
        throw new Error(
          `${label}: the catalogue lists other types than at the start, a shard would miss some`,
        );
      const cm = /^\d+\.\d cm$/;
      const shot = (name) =>
        out.replace(/\.png$/, `-${name}${device.hasTouch ? '-phone' : ''}.png`);
      for (const { id, href } of types.filter((t) => runs(`${label}/piece/${t.id}`))) {
        const seen = { errors: pages.errors.length, failed: pages.failed.length };
        const unseen = () =>
          whatThePageShows(p, pages.errors.slice(seen.errors), pages.failed.slice(seen.failed));
        await p.goto(at(href), { waitUntil: 'networkidle', timeout: TIMEOUT.PAGE });
        await p.locator('h1').waitFor({ timeout: TIMEOUT.APPEARS });
        const unloaded = await chunkLoaded(p, 'piece-page').then(
          () => undefined,
          (error) => redact(error.message),
        );
        const canvas =
          unloaded === undefined &&
          (await p
            .locator('.piece-viewport canvas')
            .waitFor({ timeout: TIMEOUT.APPEARS })
            .then(() => true)
            .catch(() => false));
        if (!canvas) {
          check(
            `${label}: ${id} draws in 3D with dimensions in cm`,
            false,
            `no canvas; ${[unloaded, await unseen()].filter(Boolean).join('; ')}`,
          );
          lap(`${label}/piece/${id}`);
          continue;
        }
        const labels = await p
          .locator('.dimension-label')
          .first()
          .waitFor({ timeout: TIMEOUT.REACTS })
          .then(() => p.locator('.dimension-label').allTextContents())
          .catch(() => []);
        const listed = await p.locator('.piece-dimensions dd').allTextContents();
        check(
          `${label}: ${id} draws in 3D with dimensions in cm`,
          canvas &&
            labels.length > 0 &&
            labels.every((t) => cm.test(t.trim())) &&
            listed.length >= labels.length &&
            listed.every((t) => cm.test(t.trim())),
          `${SCENE}; ${labels.join(', ')}`,
        );
        if (id === RGB_LIGHT.id) {
          const scene = () =>
            p.locator('.piece-viewport canvas').evaluate((c) => ({
              lights: (c.dataset.lights ?? '').split(' '),
              glows: (c.dataset.glows ?? '').split(' '),
            }));
          const hex = p.getByRole('textbox', { name: RGB_LIGHT.hex });
          const shown = await hex
            .waitFor({ timeout: TIMEOUT.APPEARS })
            .then(() => true)
            .catch(() => false);
          let drawn = { lights: [], glows: [] };
          let stepped = '';
          if (shown) {
            await hex.fill(RGB_LIGHT.picked);
            await hex.press('Enter');
            await p
              .waitForFunction(
                (colour) => {
                  const c = document.querySelector('.piece-viewport canvas');
                  return (
                    c?.dataset.glows?.split(' ').includes(colour) &&
                    c?.dataset.lights?.split(' ').includes(colour)
                  );
                },
                RGB_LIGHT.picked,
                { timeout: TIMEOUT.REACTS },
              )
              .catch(() => {});
            drawn = await scene();
            const hue = p.getByRole('slider', { name: 'Hue' });
            await hue.focus();
            await hue.press('ArrowRight');
            stepped = await hex.inputValue();
          }
          check(
            `${label}: ${id}: a colour picked on its wheel colours the strip and its light`,
            shown &&
              drawn.glows.includes(RGB_LIGHT.picked) &&
              drawn.lights.includes(RGB_LIGHT.picked) &&
              /^#[0-9a-f]{6}$/.test(stepped) &&
              stepped !== RGB_LIGHT.picked,
            `${shown ? '' : 'no colour wheel; '}${JSON.stringify(drawn)}; after ArrowRight on the hue ${stepped}`,
          );
        }
        if (id.startsWith('garden.')) {
          const text = (
            (await p
              .locator('.piece-mounting')
              .textContent()
              .catch(() => '')) ?? ''
          ).trim();
          const kindLine =
            (await p
              .locator('.piece-kind')
              .textContent()
              .catch(() => '')) ?? '';
          await p
            .getByText(/uses? in this environment/)
            .first()
            .waitFor({ timeout: TIMEOUT.ANSWER })
            .catch(() => {});
          const edit = p.getByRole('switch', { name: 'Edit', exact: true });
          const editable = (await edit.count()) > 0;
          if (editable) await press(edit);
          const place = await p.getByRole('button', { name: 'Place…' }).count();
          if (editable) await press(p.getByRole('switch', { name: 'Edit', exact: true }));
          check(
            `${label}: ${id} is under /catalog/outdoor/, stands on the ground and offers no Place`,
            href === `/catalog/outdoor/${id}` &&
              /^Stands on the ground outside/.test(text) &&
              kindLine.startsWith('Outdoor') &&
              place === 0,
            `${href}; ${kindLine}; ${text}; ${place} Place buttons`,
          );
        }
        const mounted = MOUNTED_TYPES[id];
        if (mounted) {
          const text =
            (await p
              .locator('.piece-mounting')
              .textContent()
              .catch(() => '')) ?? '';
          const kindLine =
            (await p
              .locator('.piece-kind')
              .textContent()
              .catch(() => '')) ?? '';
          check(
            `${label}: ${id} is under /catalog/${mounted.kind}/ and says how it is mounted`,
            href === `/catalog/${mounted.kind}/${id}` &&
              mounted.mounting.test(text.trim()) &&
              kindLine.startsWith(mounted.kind === 'fixtures' ? 'Fixtures' : 'Furniture'),
            `${href}; ${kindLine}; ${text}`,
          );
          await p
            .getByText(/uses? in this environment/)
            .first()
            .waitFor({ timeout: TIMEOUT.ANSWER })
            .catch(() => {});
          const viewPlace = await p.getByRole('button', { name: 'Place…' }).count();
          check(`${label}: ${id} offers no Place in view mode`, viewPlace === 0, `${viewPlace}`);
          await press(p.getByRole('switch', { name: 'Edit', exact: true }));
          const place = await p.getByRole('button', { name: 'Place…' }).count();
          check(`${label}: ${id} offers Place in edit mode`, place === 1, `${place} Place buttons`);
          await press(p.getByRole('switch', { name: 'Edit', exact: true }));
          if (!device.hasTouch) {
            await p.getByRole('button', { name: 'Place…' }).waitFor({
              state: 'detached',
              timeout: TIMEOUT.REACTS,
            });
            await restedForShot(p);
            await p.screenshot({ path: shot(id.replace('.', '-')) });
          }
        }
        if (id.startsWith('window.') || id.startsWith('door.') || id.startsWith('gate.')) {
          if (!device.hasTouch && id === 'window.casement')
            await p.screenshot({ path: shot('window') });
          const section = viewSwitch(p, 'Section');
          const switchShown = await section
            .waitFor({ timeout: TIMEOUT.REACTS })
            .then(() => true)
            .catch(() => false);
          if (!switchShown) {
            check(
              `${label}: ${id} has its section`,
              false,
              `no Section control; ${await unseen()}`,
            );
            lap(`${label}/piece/${id}`);
            continue;
          }
          await press(section);
          const svg = p.locator('svg.section');
          const drawnAfter = Date.now();
          const svgShown = await svg
            .waitFor({ timeout: TIMEOUT.REACTS })
            .then(() => true)
            .catch(() => false);
          const svgWaited = Date.now() - drawnAfter;
          const roles = await svg
            .locator('rect[data-role]')
            .evaluateAll((rects) => rects.map((r) => r.dataset.role));
          const glazed = /^(window\.(casement|tilt-turn)|door\.french)$/.test(id);
          const wall = id.startsWith('window.') && id !== 'window.roof';
          const ok = glazed
            ? roles.includes('frame') && roles.includes('glass')
            : id.startsWith('door.')
              ? roles.includes('frame')
              : roles.length > 0;
          const sectionLabels = await p.locator('.section-labels dd').allTextContents();
          check(
            `${label}: ${id} has its section`,
            ok &&
              (!wall || roles.includes('wall')) &&
              sectionLabels.every((t) => cm.test(t.trim())),
            `${[...new Set(roles)].join(', ')}; ${sectionLabels.join(', ')}${svgShown ? '' : `; the section drawing was not visible after ${svgWaited} ms`}`,
          );
          if (!device.hasTouch && id === 'window.casement')
            await p.screenshot({ path: shot('window-section') });
          if (!device.hasTouch && id === 'door.french') {
            await press(viewSwitch(p, '3D'));
            await p
              .locator('.dimension-label')
              .first()
              .waitFor({ timeout: TIMEOUT.REACTS })
              .catch(() => {});
            await restedForShot(p);
            await p.screenshot({ path: shot('door') });
          }
        }
        lap(`${label}/piece/${id}`);
      }

      if (runs(`${label}/catalogue`)) {
        await p.goto(at('/catalog/furniture/furniture.bed'), {
          waitUntil: 'networkidle',
          timeout: TIMEOUT.PAGE,
        });
        await p.locator('.piece-viewport canvas').waitFor({ timeout: TIMEOUT.APPEARS });
        const hex = p.getByRole('textbox', { name: 'Colour, hex' });
        await hex.fill('#336699');
        await hex.blur();
        const width = p.getByRole('textbox', { name: 'Width', exact: true });
        await width.fill('180');
        await width.blur();
        await until(
          p,
          'the bed to be 180.0 cm wide in its dimensions, its labels and the address',
          () =>
            new URLSearchParams(window.location.search).has('p') &&
            document.querySelector('.piece-dimensions dd')?.textContent === '180.0 cm' &&
            [...document.querySelectorAll('.dimension-label')].some(
              (label) => label.textContent === '180.0 cm',
            ),
          null,
          { timeout: TIMEOUT.REACTS },
        ).catch(() => {});
        const shown = await p.locator('.piece-dimensions dd').first().textContent();
        const labelled = await p.locator('.dimension-label').allTextContents();
        check(
          `${label}: the playground changes the bed live`,
          shown === '180.0 cm' &&
            labelled.includes('180.0 cm') &&
            (await hex.inputValue()) === '#336699',
          `${shown}; ${labelled.join(', ')}`,
        );
        check(
          `${label}: the playground state is in the address`,
          new URL(p.url()).searchParams.has('p'),
          p.url(),
        );
        await width.fill('500');
        check(
          `${label}: a size beyond the limit is not applied`,
          (await p.getByRole('alert').textContent()) === 'At most 220.0 cm' &&
            (await p.locator('.piece-dimensions dd').first().textContent()) === '180.0 cm',
        );
        await width.blur();
        if (device.hasTouch) {
          const wide = await p.evaluate(() => document.scrollingElement.scrollWidth);
          check(
            `${label}: the piece page does not scroll sideways`,
            wide <= viewport.width,
            `${wide} px`,
          );
          const small = await p
            .locator(
              '.piece-page button, .playground-field, .playground-color, .playground-slider, .piece-toggle, .page-back',
            )
            .evaluateAll(missedTouches, TOUCH);
          check(
            `${label}: piece page controls take a touch at least ${TOUCH} px across`,
            small.length === 0,
            small.join(', '),
          );
          const stage = await p.locator('.piece-viewport').boundingBox();
          check(
            `${label}: the inspector takes about 40 % of the height upright`,
            stage !== null && Math.abs(stage.height / viewport.height - 0.4) < 0.05,
            stage ? `${Math.round(stage.height)} px` : 'not shown',
          );
          await p.evaluate(() => window.scrollTo(0, 0));
          await scrolledTo(p, 0);
          await restedForShot(p);
          await p.screenshot({ path: shot('bed') });
          await p.setViewportSize(across);
          await laidOut(p, across);
          await restedForShot(p);
          const acrossStage = await p.locator('.piece-viewport').boundingBox();
          const acrossWide = await p.evaluate(() => document.scrollingElement.scrollWidth);
          check(
            `${label}: the inspector is usable across (${across.width}x${across.height})`,
            acrossStage !== null &&
              acrossStage.height >= 150 &&
              acrossStage.width >= 300 &&
              acrossWide <= across.width,
            acrossStage
              ? `${Math.round(acrossStage.width)}x${Math.round(acrossStage.height)}, ${acrossWide} px wide`
              : 'not shown',
          );
          await p.screenshot({ path: shot('bed-across') });
          await p.setViewportSize(viewport);
        } else {
          await p.screenshot({ path: shot('bed') });
        }
      }
      check(
        `${label}: no console or page errors on the piece pages`,
        pages.errors.length === 0,
        pages.errors.slice(0, 5).map(redact).join(' | '),
      );
      await pages.context.close();
      lap(`${label}/playground`);

      if (runs(`${label}/catalogue`)) {
        await usesStep({ label, device, open, press, base, homeId, shot });
        lap(`${label}/uses`);
      }
    }
    check(
      'nothing was written: every write was answered in the browser',
      blocked.length === 0,
      blocked.join(', '),
    );
    console.log(`answered in the browser: ${faked.join(', ') || 'nothing'}`);
    console.log(
      `screenshots ${out} ${out.replace(/\.png$/, '-phone.png')} and ${out.replace(/\.png$/, '-*.png')}`,
    );
  } finally {
    await browser.close();
  }
}

async function listTypes(browser, host, url) {
  const context = await browser.newContext();
  await context.route('**/*', (route) => {
    const request = route.request();
    if (new URL(request.url()).host !== host) return route.continue();
    if (answeredInfrastructure(route, host)) return;
    if (!['GET', 'HEAD'].includes(request.method())) return route.abort();
    return route.continue({ headers: { ...request.headers(), authorization: `Bearer ${token}` } });
  });
  try {
    const page = await context.newPage();
    await page.goto(url, { waitUntil: 'networkidle', timeout: TIMEOUT.PAGE });
    if (new URL(page.url()).host !== host)
      throw new Error('ended on another host (login redirect?)');
    await page.locator(CARD).first().waitFor({ timeout: TIMEOUT.APPEARS });
    return await page.locator(CARD).evaluateAll((cards) => cards.map((c) => c.dataset.typeId));
  } finally {
    await context.close();
  }
}

const WINDOW = 'window.casement';

const cameTrue = (page, fn, arg) =>
  comes(page.waitForFunction(fn, arg, { timeout: TIMEOUT.APPEARS }));

async function usesStep({ label, device, open, press, base, homeId, shot }) {
  const url = (p) => new URL(p, base).href;
  let facts;

  {
    const { context, page, errors } = await open();
    await page.goto(url('/'), { waitUntil: 'domcontentloaded', timeout: TIMEOUT.PAGE });
    facts = await page.evaluate(
      async ({ id }) => {
        const homes = (await (await fetch('/api/homes')).json()).items;
        const usage = (await (await fetch('/api/catalog/usage')).json()).counts;
        return {
          home: id ?? homes[0]?.id,
          count: usage['door.interior'],
        };
      },
      { id: homeId ?? null },
    );
    await page.goto(url(`/catalog/openings/door.interior?home=${encodeURIComponent(facts.home)}`), {
      waitUntil: 'networkidle',
      timeout: TIMEOUT.PAGE,
    });
    await page.locator('.piece-page h1').waitFor({ timeout: TIMEOUT.APPEARS });
    if ((await page.getByRole('region', { name: 'Uses' }).count()) === 0) {
      console.log(
        `skip  ${label}: this build's piece page has no uses (before #45): step 7 left out`,
      );
      await context.close();
      return;
    }
    const count = page.locator('.uses-count');
    await count.waitFor({ timeout: TIMEOUT.APPEARS }).catch(() => {});
    check(
      `${label}: where-used counts the uses as the catalogue does`,
      (await count.count()) === 1 &&
        (await count.textContent()) ===
          `${facts.count} use${facts.count === 1 ? '' : 's'} in this environment`,
      (await count.count()) ? await count.textContent() : 'not shown',
    );
    const rows = page.locator('.use-row');
    const links = await page
      .getByRole('link', { name: /in model$/ })
      .evaluateAll((as) => as.map((a) => new URL(a.href).search));
    check(
      `${label}: every use links to the model (?focus=)`,
      links.length > 0 &&
        links.length <= (await rows.count()) &&
        links.every((q) => q.includes('focus=')),
      `${await rows.count()} rows, ${links.length} links`,
    );
    const section = page.getByRole('region', { name: 'Uses' });
    await section.scrollIntoViewIfNeeded().catch(() => {});
    await section
      .screenshot({ path: shot('uses'), timeout: TIMEOUT.PAGE })
      .catch((error) => console.log(`no uses screenshot: ${redact(error.message)}`));
    check(
      `${label}: no console or page errors on where-used`,
      errors.length === 0,
      errors.slice(0, 3).map(redact).join(' | '),
    );
    await context.close();
  }

  {
    const puts = [];
    const fake = (method, path, body) => {
      if (method !== 'PUT' || !/^\/api\/homes\/[^/]+\/opening-overrides\/[^/]+$/.test(path))
        return undefined;
      puts.push(JSON.parse(body));
      return {
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'catalog smoke: not saved' }),
      };
    };
    const { context, page, errors } = await open({ fake });
    await page.goto(url('/'), { waitUntil: 'domcontentloaded', timeout: TIMEOUT.PAGE });
    const picked = await page.evaluate(
      async ({ home, type }) => {
        const res = await fetch(`/api/homes/${home}/uses?typeId=${type}`);
        if (!res.ok) return undefined;
        const items = (await res.json()).items.filter(
          (u) => u.source === 'git' && u.status === 'ok',
        );
        return items.find((u) => u.id === 'souterrain-kitchen-window') ?? items[0];
      },
      { home: facts.home, type: WINDOW },
    );
    check(`${label}: the home has a ${WINDOW} to open`, picked !== undefined);
    if (picked) {
      const colour = picked.effective.frameColor === '#2a5d8f' ? '#8f2a5d' : '#2a5d8f';
      await page.goto(
        url(`/catalog/openings/${WINDOW}?home=${encodeURIComponent(facts.home)}#use=${picked.id}`),
        { waitUntil: 'networkidle', timeout: TIMEOUT.PAGE },
      );
      const row = page.locator(`[id="use-${facts.home}-${picked.id}"]`);
      const editor = page.getByRole('region', { name: `Edit ${picked.name}` });
      check(
        `${label}: in view mode #use= opens the history, with no editor, Edit or Undo`,
        (await row
          .getByRole('region', { name: 'History' })
          .waitFor({ timeout: TIMEOUT.APPEARS })
          .then(
            () => true,
            () => false,
          )) &&
          (await editor.count()) === 0 &&
          (await row.getByRole('button', { name: `Edit ${picked.name}` }).count()) === 0 &&
          (await row.getByRole('button', { name: /^Undo/ }).count()) === 0,
      );
      await press(page.getByRole('switch', { name: 'Edit', exact: true }));
      check(
        `${label}: #use= opens the use's editor`,
        await editor.waitFor({ timeout: TIMEOUT.APPEARS }).then(
          () => true,
          () => false,
        ),
      );
      if (!device.hasTouch) {
        const hex = editor.getByRole('textbox', { name: 'Frame colour, hex' });
        await hex.fill(colour);
        await hex.blur();
        const answered = page.waitForResponse(
          (response) =>
            response.request().method() === 'PUT' &&
            /\/opening-overrides\//.test(new URL(response.url()).pathname),
          { timeout: TIMEOUT.ANSWER },
        );
        await press(editor.getByRole('button', { name: 'Save', exact: true }));
        await comes(answered);
        check(
          `${label}: Save sends the edit (answered in the browser, nothing is written)`,
          puts.length === 1 && puts[0].params?.frameColor === colour,
          JSON.stringify(puts[0] ?? {}),
        );
        check(
          `${label}: the row still shows the stored overrides`,
          (await row.getByLabel('Overrides').filter({ hasText: colour }).count()) === 0,
        );
      }
      const history = row.getByRole('region', { name: 'History' });
      await press(row.getByRole('button', { name: `History of ${picked.name}` }));
      check(
        `${label}: the history opens (read-only)`,
        await history.waitFor({ timeout: TIMEOUT.APPEARS }).then(
          () => true,
          () => false,
        ),
      );
      await row.scrollIntoViewIfNeeded();
      await until(
        page,
        'the history row to rest in view',
        (element) => {
          const box = element.getBoundingClientRect();
          return box.top >= 0 && box.top < window.innerHeight;
        },
        await row.elementHandle(),
        { timeout: TIMEOUT.REACTS },
      ).catch(() => {});
      await row
        .screenshot({ path: shot('history'), timeout: TIMEOUT.PAGE })
        .catch((error) => console.log(`no history screenshot: ${redact(error.message)}`));
    }
    check(
      `${label}: no console or page errors while opening the editor`,
      errors.filter((e) => !/status of 500|catalog smoke/.test(e)).length === 0,
      errors.slice(0, 3).map(redact).join(' | '),
    );
    await context.close();
  }

  const placeHome = facts.home;
  {
    const posts = [];
    const fake = (method, path, body) => {
      if (method !== 'POST' || !/^\/api\/homes\/[^/]+\/placements$/.test(path)) return undefined;
      const sent = JSON.parse(body);
      posts.push(sent);
      const at = new Date().toISOString();
      return {
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify({
          id: 'catalog-smoke-place',
          homeId: path.split('/')[3],
          typeId: sent.typeId,
          name: 'Catalog smoke · Bed',
          levelId: sent.levelId,
          roomId: null,
          position: sent.position,
          rotationY: sent.rotationY ?? 0,
          params: sent.params ?? {},
          version: 1,
          createdAt: at,
          updatedAt: at,
          removedAt: null,
          purgeAt: null,
        }),
      };
    };
    const { context, page } = await open({ fake });
    const p = `/catalog/furniture/furniture.bed?home=${encodeURIComponent(placeHome)}&p=${Buffer.from(JSON.stringify({ width: 1.8 })).toString('base64url')}`;
    await page.goto(url(p), { waitUntil: 'networkidle', timeout: TIMEOUT.PAGE });
    await page
      .getByText(/uses? in this environment/)
      .first()
      .waitFor({ timeout: TIMEOUT.ANSWER })
      .catch(() => {});
    check(
      `${label}: the bed's page offers no Place in view mode`,
      (await page.getByRole('button', { name: 'Place…' }).count()) === 0,
    );
    await press(page.getByRole('switch', { name: 'Edit', exact: true }));
    const placeButton = page.getByRole('button', { name: 'Place…' });
    await placeButton.waitFor({ timeout: TIMEOUT.APPEARS }).catch(() => {});
    if ((await placeButton.count()) === 1) {
      await press(placeButton);
      const form = page.getByRole('form', { name: 'Place' });
      await form.waitFor({ timeout: TIMEOUT.REACTS });
      await form.scrollIntoViewIfNeeded();
      await form.screenshot({ path: shot('place') }).catch(() => {});
      await press(form.getByRole('button', { name: 'Place and open in the viewer' }));
      const opened = await cameTrue(page, () => window.location.pathname === '/');
      const search = new URL(page.url()).searchParams;
      check(
        `${label}: Place sends the playground values and opens the viewer on the new piece`,
        opened &&
          posts.length === 1 &&
          posts[0].typeId === 'furniture.bed' &&
          posts[0].params?.width === 1.8 &&
          search.get('focus') === 'catalog-smoke-place' &&
          search.get('panel') === 'furniture' &&
          search.get('home') === placeHome,
        `${JSON.stringify(posts[0] ?? {})} → ${page.url().replace(base, '')}`,
      );
    } else {
      check(`${label}: the bed's page offers Place`, false);
    }
    await context.close();
  }
}

smoke(process.argv[2], process.argv[3]).then(
  () => {
    console.log(failures.length ? `FAILED: ${failures.join('; ')}` : 'catalog smoke test passed');
    process.exit(failures.length ? 1 : 0);
  },
  (error) => {
    console.error(`FAILED: ${redact(error.message)}`);
    process.exit(1);
  },
);
