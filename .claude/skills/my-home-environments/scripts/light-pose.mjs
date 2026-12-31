import { POSE, POSE_MINUTES, poseFindings } from './brightness.mjs';
import { addSiteScript, explainLoads } from './browser.mjs';
import { answeredInfrastructure } from './infrastructure.mjs';
import { framesSince } from './light-frames.mjs';
import { loadingScreenGone, SCENE } from './scene.mjs';
import { TIMEOUT } from './timeouts.mjs';
import { settled } from './waits.mjs';

export const POSES = Object.keys(POSE_MINUTES).map((time) => ({ time }));
export const posePart = (pose) => `pose/${pose.time}`;

function routed(context, host) {
  return context.route('**/*', (route) => {
    const request = route.request();
    if (new URL(request.url()).host !== host) return route.continue();
    if (answeredInfrastructure(route, host)) return;
    if (!['GET', 'HEAD'].includes(request.method())) return route.abort();
    return route.continue({
      headers: { ...request.headers(), authorization: `Bearer ${process.env.SITE_TOKEN ?? ''}` },
    });
  });
}

async function poseFrame(
  browser,
  { base, host, homeId, y, minute, adapts },
  { redact, sessionKey },
) {
  const context = await browser.newContext({ viewport: POSE.viewport });
  try {
    await routed(context, host);
    await addSiteScript(
      context,
      ([key, session, graphics]) => {
        if (window.sessionStorage.getItem(key) === null)
          window.sessionStorage.setItem(
            key,
            JSON.stringify({ v: 2, value: { ...session, savedAt: Date.now() } }),
          );
        window.localStorage.setItem('my-home.graphics', graphics);
        window.__myHomeFrameSampling = true;
      },
      [
        sessionKey,
        {
          homeId,
          view: 'first',
          mode: 'manual',
          figure: {
            x: POSE.x,
            y,
            z: POSE.z,
            levelId: POSE.levelId,
            yaw: POSE.yaw,
            pitch: POSE.pitch,
          },
        },
        JSON.stringify({ v: 1, value: { sun: 'fixed', sunMinute: minute } }),
      ],
    );
    const page = explainLoads(await context.newPage());
    await page.clock.setFixedTime(new Date(POSE.date));
    const errors = [];
    page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
    const query = new URLSearchParams({ walk: 'first', perf: '1', hints: 'off', quality: 'fast' });
    query.set('home', homeId);
    if (!adapts) query.set('adapt', 'off');
    const response = await page.goto(new URL(`/?${query}`, base).href, {
      waitUntil: 'networkidle',
      timeout: TIMEOUT.PAGE,
    });
    const status = response?.status() ?? 0;
    if (status >= 400)
      throw new Error(`${host} answered ${status} for the page: the environment, not the view`);
    await page.waitForSelector(SCENE, { timeout: TIMEOUT.APPEARS });
    await loadingScreenGone(page, TIMEOUT.SETTLE);
    await settled(page, { tier: 'fast' });
    const { settled: frame } = await framesSince(page, 0);
    if (errors.length) throw new Error(errors.slice(0, 2).map(redact).join(' | '));
    return frame;
  } finally {
    await context.close();
  }
}

export async function shootPose(browser, { time, base, host, homeId, levels }, helpers) {
  const { check, redact } = helpers;
  const minute = POSE_MINUTES[time];
  const y = levels.find((level) => level.id === POSE.levelId)?.elevation ?? 0;
  const at = { base, host, homeId, y: typeof y === 'object' ? y.value : y, minute };
  let drawn = '';
  try {
    const adapted = await poseFrame(browser, { ...at, adapts: true }, helpers);
    const fixed = await poseFrame(browser, { ...at, adapts: false }, helpers);
    console.log(`note  ${poseFindings(minute, adapted, fixed)}`);
  } catch (error) {
    drawn = redact(error.message).split('\n')[0];
  }
  check(
    `the calibration pose at minute ${minute} is drawn with and without eye adaptation`,
    drawn === '',
    drawn,
    false,
  );
}
