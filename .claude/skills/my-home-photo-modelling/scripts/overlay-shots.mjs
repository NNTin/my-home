import { createRequire } from 'node:module';
import path from 'node:path';
import { answeredInfrastructure } from '../../my-home-environments/scripts/infrastructure.mjs';
import { loadingScreenGone, SCENE } from '../../my-home-environments/scripts/scene.mjs';
import { TIMEOUT } from '../../my-home-environments/scripts/timeouts.mjs';
import { settled, until } from '../../my-home-environments/scripts/waits.mjs';

const require = createRequire(path.join(process.env.MY_HOME_PLAYWRIGHT_DIR, 'package.json'));
const { chromium } = require('playwright');

const { SITE_BASE, SITE_HOST, SITE_TOKEN = '' } = process.env;
const [out, home, width, height, opacity, ...ids] = process.argv.slice(2);
const LAUNCH_ARGS = ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
const HIDE_UI = `* { visibility: hidden !important; } ${SCENE}, img.photo-overlay { visibility: visible !important; }`;

const redact = (text) => {
  let s = String(text).replace(/eyJ[\w-]+\.[\w-]+\.[\w-]+/g, '[redacted-jwt]');
  if (SITE_TOKEN.length >= 8) s = s.split(SITE_TOKEN).join('[redacted]');
  return s;
};

const browser = await chromium.launch({ args: LAUNCH_ARGS });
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
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(redact(e.message)));
    try {
      await page.goto(`/?home=${encodeURIComponent(home)}&panel=photos&hints=off`, {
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
