import { addSiteScript } from './browser.mjs';
import {
  CATALOGUE_COLD,
  catalogueLoad,
  firstThumbnailAt,
  firstThumbnailTimed,
  readColdStart,
  watchBoot,
  watchThumbnails,
} from './cold-start.mjs';
import { answeredInfrastructure } from './infrastructure.mjs';
import { timed } from './parts.mjs';
import { PHONE_CPU_SLOWDOWN } from './perf-drag.mjs';
import { loadingScreenGone } from './scene.mjs';
import { TIMEOUT } from './timeouts.mjs';
import { imagesShown, until } from './waits.mjs';

const CACHED_LOADS = 3;

async function firstThumbnail(page) {
  await loadingScreenGone(page, TIMEOUT.SETTLE);
  await until(page, 'the catalogue to show its first thumbnail', firstThumbnailAt);
  await imagesShown(page);
  return page.evaluate(firstThumbnailAt);
}

export async function catalogueCold(browser, { device, viewport, homeId, site, counted }) {
  const { base, host, token } = site;
  const context = await browser.newContext(viewport);
  await addSiteScript(context, watchBoot);
  await addSiteScript(context, watchThumbnails);
  await context.route('**/*', (route) => {
    const request = route.request();
    if (new URL(request.url()).host !== host) return route.continue();
    if (answeredInfrastructure(route, host)) return;
    if (!['GET', 'HEAD'].includes(request.method())) return route.abort();
    return route.continue({ headers: { ...request.headers(), authorization: `Bearer ${token}` } });
  });
  const page = await context.newPage();
  const cpu = await context.newCDPSession(page);
  await cpu.send('Emulation.setCPUThrottlingRate', { rate: PHONE_CPU_SLOWDOWN });
  try {
    await page.goto(new URL(`/catalog?home=${homeId}`, base).href, {
      waitUntil: 'networkidle',
      timeout: TIMEOUT.PAGE,
    });
    await loadingScreenGone(page, TIMEOUT.SETTLE);
    const load = catalogueLoad(await page.evaluate(readColdStart));
    counted(device, CATALOGUE_COLD, load.packages3d.length);
    console.log(
      `      on a ${device}: the catalogue's cold load asked for ${load.scripts} scripts, ${(load.sentBytes / 1000).toFixed(1)} kB as sent${load.packages3d.length ? `: ${load.packages3d.join(', ')}` : ''}`,
    );
    timed(firstThumbnailTimed(device, PHONE_CPU_SLOWDOWN, 'cold'), [await firstThumbnail(page)]);
    const cached = [];
    for (let run = 0; run < CACHED_LOADS; run++) {
      await page.reload({ timeout: TIMEOUT.PAGE });
      cached.push(await firstThumbnail(page));
    }
    timed(firstThumbnailTimed(device, PHONE_CPU_SLOWDOWN, 'cached'), cached);
  } finally {
    await cpu.detach();
    await context.close();
  }
}
