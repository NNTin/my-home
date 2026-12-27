import { answeredInfrastructure } from './infrastructure.mjs';
import { spansOf } from './page-profile.mjs';
import { timed } from './parts.mjs';
import { PHONE_CPU_SLOWDOWN } from './perf-drag.mjs';
import { loadingScreenGone } from './scene.mjs';
import { TIMEOUT } from './timeouts.mjs';
import { settled } from './waits.mjs';

export const FRONT_LAYER = "CANVAS class='sakuga-fx'";

export const FRONT_PAINT = `on a phone, CPU ${PHONE_CPU_SLOWDOWN}x slower: Paint on canvas.sakuga-fx during the cold start`;

export function paintOn(traceEvents, node = FRONT_LAYER) {
  const paints = spansOf(traceEvents).filter(
    (e) => e.name === 'Paint' && e.args?.data?.nodeName === node,
  );
  return { paints: paints.length, ms: paints.reduce((sum, e) => sum + e.dur / 1000, 0) };
}

export async function frontPaintCold(browser, { viewport, path, site, check }) {
  const { base, host, token } = site;
  const context = await browser.newContext(viewport);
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
  let tracing = false;
  try {
    await browser.startTracing(page, { categories: ['devtools.timeline'] });
    tracing = true;
    await page.goto(new URL(path, base).href, { waitUntil: 'networkidle', timeout: TIMEOUT.PAGE });
    await loadingScreenGone(page, TIMEOUT.SETTLE);
    await settled(page, { tier: 'fast' });
    const trace = JSON.parse((await browser.stopTracing()).toString());
    tracing = false;
    const front = paintOn(trace.traceEvents ?? trace);
    const hud = await page.evaluate(() => globalThis.SakugaFX?.stats);
    check(
      `${FRONT_PAINT}: the trace has the front layer's paints`,
      front.paints > 0,
      `${front.paints} Paint events`,
    );
    timed(FRONT_PAINT, [front.ms]);
    console.log(
      `      on a phone: ${front.paints} Paint events on canvas.sakuga-fx in the trace; the layer drew ${hud?.paints} times, ${hud?.held} frames held back`,
    );
    return front;
  } finally {
    if (tracing) await browser.stopTracing().catch(() => {});
    await cpu.detach().catch(() => {});
    await context.close();
  }
}
