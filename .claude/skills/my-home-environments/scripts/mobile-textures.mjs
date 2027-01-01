import { heldBack } from './cold-start.mjs';
import { answeredInfrastructure } from './infrastructure.mjs';
import { SCENE } from './scene.mjs';
import { watchStoreTextures } from './store-textures.mjs';
import { TIMEOUT } from './timeouts.mjs';
import { reacted, settled as viewSettled, until } from './waits.mjs';

export async function textureChecks(browser, { device, base, host, homeId, token, check }) {
  const phone = device === 'phone';
  const where = `on a ${device}`;
  const context = await browser.newContext(
    phone
      ? {
          viewport: { width: 390, height: 844 },
          hasTouch: true,
          isMobile: true,
          deviceScaleFactor: 2,
        }
      : { viewport: { width: 1440, height: 900 } },
  );
  const requested = [];
  let release;
  const held = new Promise((resolve) => (release = resolve));
  let releaseLater;
  const later = new Promise((resolve) => (releaseLater = resolve));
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
    if (heldBack(url.pathname)) await later;
    return route.continue({ headers: { ...request.headers(), authorization: `Bearer ${token}` } });
  });
  const page = await context.newPage();
  const store = watchStoreTextures(page);
  const perf = () => page.evaluate(() => window.__myHomePerf?.());
  try {
    const query = new URLSearchParams({
      quality: 'fast',
      perf: '1',
      hints: 'off',
      graphics: 'default',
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
    await until(
      page,
      'every texture to arrive or fail',
      (asked) => {
        const now = window.__myHomePerf?.();
        return now !== undefined && now.textureFiles + now.textureFailures >= asked;
      },
      requested.length,
      { timeout: TIMEOUT.SETTLE },
    ).catch((error) => console.log(`      (${error.message})`));
    await until(
      page,
      'a frame drawn with the textures',
      (frames) => (window.__myHomePerf?.().frames ?? 0) > frames,
      (await perf()).frames,
      { timeout: TIMEOUT.REACTS },
    ).catch((error) => console.log(`      (${error.message})`));
    const after = await perf();
    releaseLater();
    const settled = await viewSettled(page).then(
      () => true,
      () => false,
    );
    check(`${where}: the view settles once the textures are here`, settled);
    const stored = await store.settled(TIMEOUT.SETTLE);
    if (stored.expected.length === 0)
      console.log(`skip  store textures ${where}: the image store serves none the seed names`);
    else
      check(
        `${where}: each seed texture the image store serves is asked for and arrives as an image`,
        stored.failed.length === 0,
        stored.detail,
      );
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
    releaseLater();
    await context.close();
  }
}
