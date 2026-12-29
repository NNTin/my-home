import path from 'node:path';
import { addSiteScript, launch, redact } from '../../my-home-environments/scripts/browser.mjs';
import { answeredInfrastructure } from '../../my-home-environments/scripts/infrastructure.mjs';
import { loadingScreenGone, SCENE } from '../../my-home-environments/scripts/scene.mjs';
import { TIMEOUT } from '../../my-home-environments/scripts/timeouts.mjs';
import { settled, until } from '../../my-home-environments/scripts/waits.mjs';

const {
  SITE_BASE,
  SITE_HOST,
  SITE_TOKEN = '',
  SUN_MINUTE = '',
  GRAPHICS = '',
  LIGHT = '',
} = process.env;
const STORED_GRAPHICS =
  SUN_MINUTE || GRAPHICS
    ? JSON.stringify({
        v: 1,
        value: {
          ...(SUN_MINUTE ? { sun: 'fixed', sunMinute: Number(SUN_MINUTE) } : {}),
          ...(GRAPHICS ? JSON.parse(GRAPHICS) : {}),
        },
      })
    : '';
const [out, home, width, height, opacity, ...ids] = process.argv.slice(2);
const HIDE_UI = `* { visibility: hidden !important; } ${SCENE}, img.photo-overlay { visibility: visible !important; }`;

const browser = await launch();
let failed = 0;
try {
  for (const id of ids) {
    const context = await browser.newContext({
      baseURL: SITE_BASE,
      viewport: { width: Number(width), height: Number(height) },
    });
    await context.route('**/*', (route) => {
      const request = route.request();
      if (new URL(request.url()).host !== SITE_HOST) return route.continue();
      if (answeredInfrastructure(route, SITE_HOST)) return;
      return route.continue({
        headers: { ...request.headers(), authorization: `Bearer ${SITE_TOKEN}` },
      });
    });
    if (STORED_GRAPHICS) {
      await addSiteScript(
        context,
        (stored) => {
          localStorage.setItem('my-home.graphics', stored);
        },
        STORED_GRAPHICS,
      );
    }
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(redact(e.message)));
    try {
      const light = LIGHT ? `&light=${encodeURIComponent(LIGHT)}` : '';
      await page.goto(`/?home=${encodeURIComponent(home)}&panel=photos&hints=off${light}`, {
        timeout: TIMEOUT.PAGE,
      });
      await page.waitForSelector(SCENE, { timeout: TIMEOUT.PAGE });
      await loadingScreenGone(page, TIMEOUT.PAGE);
      await settled(page);
      await page
        .locator(`.thumbnails .thumbnail:has(img[src*="${id}"])`)
        .first()
        .click({ timeout: TIMEOUT.APPEARS });
      await page
        .getByRole('button', { name: 'View from here' })
        .click({ timeout: TIMEOUT.APPEARS });
      await settled(page);
      const hidden = await page.addStyleTag({ content: HIDE_UI });
      await settled(page);
      const short = id.slice(0, 8);
      await page.screenshot({ path: path.join(out, `${short}-model.png`), timeout: TIMEOUT.SHOT });
      await hidden.evaluate((node) => node.remove());
      await page
        .locator('.overlay-settings sakuga-checkbox')
        .first()
        .click({ timeout: TIMEOUT.APPEARS });
      await page
        .locator('.overlay-settings')
        .getByRole('slider', { name: 'Opacity' })
        .fill(String(Math.round(Number(opacity) * 20) * 5), { timeout: TIMEOUT.APPEARS });
      await page.addStyleTag({ content: HIDE_UI });
      await until(
        page,
        'the photo laid over the view',
        () => {
          const photo = document.querySelector('img.photo-overlay');
          return photo !== null && photo.complete && photo.naturalWidth > 0;
        },
        null,
        { timeout: TIMEOUT.ANSWER },
      );
      await settled(page);
      await page.screenshot({
        path: path.join(out, `${short}-overlay.png`),
        timeout: TIMEOUT.SHOT,
      });
      console.log(`ok    ${id}${errors.length ? ` (page errors: ${errors.join('; ')})` : ''}`);
    } catch (e) {
      failed += 1;
      console.log(`FAIL  ${id}: ${redact(e.message).split('\n')[0]}`);
    } finally {
      await context.close();
    }
  }
} finally {
  await browser.close();
}
process.exit(failed ? 1 : 0);
