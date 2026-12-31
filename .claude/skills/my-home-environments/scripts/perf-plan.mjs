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
