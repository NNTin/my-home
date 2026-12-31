import { cpus, totalmem } from 'node:os';
import { fixedDatePage } from './smoke-page.mjs';

export const MEASURE_DEVICE = 'phone';

export const DEVICES = {
  phone: {
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    deviceScaleFactor: 2,
  },
  desktop: { viewport: { width: 1280, height: 800 } },
};

export const VIEWER_TIME = new Date('2026-06-15T11:00:00Z');

export function perfPlan(devices, only = '') {
  if (only !== '' && only !== 'drag')
    throw new Error(`PERF_ONLY is 'drag' or not set, not '${only}'`);
  const dragOnly = only === 'drag';
  const measure = devices.includes(MEASURE_DEVICE) ? ['measure'] : [];
  return { dragOnly, parts: dragOnly ? [...devices] : [...devices, 'reference', ...measure] };
}

export const sharesLive = (device) => device === 'desktop';

export const viewerPage = fixedDatePage;

export const overLimit = (part, seconds, doing) =>
  `the ${part} part of the perf check ran over its ${seconds} s${doing ? ` while ${doing}` : ''} (perf-limits.json)`;

export function partLimits(
  limits,
  { fail, factor = 1, setTimer = setTimeout, clearTimer = clearTimeout },
) {
  let timer;
  let doing = '';
  const stop = () => {
    if (timer !== undefined) clearTimer(timer);
    timer = undefined;
  };
  return {
    doing: (what) => {
      doing = what;
    },
    next(part) {
      stop();
      doing = '';
      if (part === undefined) return;
      const seconds = limits[part];
      if (!Number.isFinite(seconds) || seconds <= 0)
        throw new Error(`the part ${part} has no time limit: add it to perf-limits.json`);
      const allowed = Math.round(seconds * factor);
      timer = setTimer(() => fail(overLimit(part, allowed, doing)), allowed * 1000);
      timer?.unref?.();
    },
    stop,
  };
}

export function measureProgress({ log, doing, now = () => Date.now() }) {
  const start = now();
  let last;
  return (status) => {
    const text = typeof status === 'string' ? status.trim() : '';
    if (text === '' || text === last) return;
    last = text;
    log(`measure  ${((now() - start) / 1000).toFixed(1)} s  ${text}`);
    doing(`running the measure page, at: ${text.replace(/…$/, '')}`);
  };
}

export const runnerLine = (cpus, bytes) =>
  `runner  ${cpus.length} CPUs${cpus[0] ? `, ${cpus[0].model.trim()}` : ''}, ${(bytes / 2 ** 30).toFixed(1)} GB of memory`;

export const runner = () => runnerLine(cpus(), totalmem());

export const MEASURE_STATUS = '[data-measure] [role=status]';
const MEASURE_TABLE = '[data-measure=done] textarea[name=table]';
const WATCH_MS = 1000;

export function watchMeasure(
  page,
  told,
  { setTimer = setInterval, clearTimer = clearInterval } = {},
) {
  let reading = false;
  const timer = setTimer(async () => {
    if (reading) return;
    reading = true;
    const status = page.evaluate(
      (selector) => document.querySelector(selector)?.textContent ?? null,
      MEASURE_STATUS,
    );
    told(await status.catch(() => null));
    reading = false;
  }, WATCH_MS);
  return () => clearTimer(timer);
}

export async function measureTable(page, doing, ms) {
  const stop = watchMeasure(page, measureProgress({ log: console.log, doing }));
  try {
    const done = page.locator(MEASURE_TABLE);
    await done.waitFor({ timeout: ms });
    return await done.inputValue();
  } finally {
    stop();
  }
}
