import { addSiteScript } from './browser.mjs';
import { TIMEOUT } from './timeouts.mjs';
import { panelAtRest, sheetAt } from './waits.mjs';

export async function closePhonePanel(page) {
  await page.getByRole('button', { name: 'Close the panel' }).tap();
  await sheetAt(page, 'collapsed').catch((error) => console.log(`      (${error.message})`));
}

export async function resetView(page, settle) {
  await page.getByRole('button', { name: /Reset view/ }).tap();
  await settle();
}

export async function openPhonePanel(page, name, { rest = true } = {}) {
  const trigger = page.getByRole('button', { name: 'Tools', exact: true });
  const tools = page.getByRole('region', { name: 'Tools' });
  await trigger.tap();
  try {
    await tools.waitFor({ timeout: TIMEOUT.REACTS });
  } catch (error) {
    const place = await page.evaluate(underTools).catch(() => undefined);
    const state = await page
      .evaluate(() => ({
        pressed: [...document.querySelectorAll('.hud-tools')].map((el) =>
          el.getAttribute('aria-pressed'),
        ),
        dialogs: [...document.querySelectorAll('dialog[open]')].map((el) =>
          el.getAttribute('aria-labelledby'),
        ),
        focused:
          document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.tagName,
        sheet: document.documentElement.dataset.appSheet,
        phone: document.documentElement.dataset.appPhone,
        phoneChanges: (window.__stateLog ?? []).filter(({ name }) => name === 'phone').slice(-8),
        taps: (window.__taps ?? []).slice(-12),
        longFrames: window.__longFrames?.slice(-8),
      }))
      .catch(() => undefined);
    throw new Error(
      `${error.message}\nTools on timeout: ${JSON.stringify({ ...state, ...place }) ?? 'unavailable'}`,
      {
        cause: error,
      },
    );
  }
  await panelAtRest(page, 'Tools');
  await tools.getByRole('button', { name }).tap();
  if (rest) await sheetAt(page, ['half', 'full']);
}

export function traceStates() {
  window.__stateLog = [];
  window.__taps = [];
  const labelOf = (el) =>
    el?.getAttribute?.('label') ??
    el?.getAttribute?.('aria-label') ??
    el?.textContent?.trim().slice(0, 40) ??
    el?.tagName;
  new MutationObserver((changes) => {
    for (const change of changes)
      if (change.target === document.documentElement)
        window.__stateLog.push({
          t: Math.round(performance.now()),
          name: change.attributeName.slice('data-app-'.length),
          value: document.documentElement.getAttribute(change.attributeName),
        });
  }).observe(document, {
    subtree: true,
    attributes: true,
    attributeFilter: ['data-app-view', 'data-app-tier', 'data-app-sheet', 'data-app-phone'],
  });
  window.__longFrames = [];
  const tapped = (type) => (event) => {
    const control = event
      .composedPath()
      .find((el) => el instanceof Element && /^(SAKUGA-|BUTTON|A$|CANVAS)/.test(el.tagName));
    window.__taps.push({ t: Math.round(performance.now()), type, on: labelOf(control) });
    if (window.__taps.length > 60) window.__taps.shift();
  };
  for (const type of ['pointerdown', 'pointerup', 'pointercancel', 'contextmenu', 'click'])
    document.addEventListener(type, tapped(type), { capture: true });
  window.addEventListener('click', tapped('click reached the window'));
  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries())
        window.__longFrames.push({
          t: Math.round(entry.startTime),
          ms: Math.round(entry.duration),
        });
      window.__longFrames.splice(0, Math.max(0, window.__longFrames.length - 20));
    }).observe({ type: 'long-animation-frame', buffered: true });
  } catch {
    window.__longFrames = undefined;
  }
}

export function underTools() {
  const box = (el) => {
    const r = el?.getBoundingClientRect();
    return r && [r.left, r.top, r.right, r.bottom].map(Math.round);
  };
  const tools = document.querySelector('.stage-tools .hud-tools');
  const r = tools?.getBoundingClientRect();
  let under = r && document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  while (under?.shadowRoot) {
    const inner = under.shadowRoot.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    if (!inner || inner === under) break;
    under = inner;
  }
  return {
    under: under && `${under.tagName}.${under.className}`,
    tools: box(tools),
    toolbar: box(document.querySelector('.item-toolbar')),
  };
}

function describeScreen() {
  const named = (el) =>
    el.getAttribute('label') ??
    el.getAttribute('aria-label') ??
    el.getAttribute('aria-labelledby') ??
    el.textContent?.trim().slice(0, 40) ??
    el.tagName;
  const visible = (el) => el.getClientRects().length > 0;
  return {
    at: Math.round(performance.now()),
    dialogs: [...document.querySelectorAll('dialog[open]')].map(named),
    regions: [...document.querySelectorAll('[role="region"]')].filter(visible).map(named),
    focused: document.activeElement ? named(document.activeElement) : undefined,
    sheet: document.documentElement.dataset.appSheet,
    buttons: [
      ...document.querySelectorAll('sakuga-button, sakuga-icon-button, button, [role="button"]'),
    ]
      .filter(visible)
      .map(named)
      .slice(0, 40),
    sheetChanges: (window.__stateLog ?? []).filter(({ name }) => name === 'sheet').slice(-8),
    phoneChanges: (window.__stateLog ?? []).filter(({ name }) => name === 'phone').slice(-8),
    taps: (window.__taps ?? []).slice(-24),
    longFrames: window.__longFrames?.slice(-8),
  };
}

export async function closeWithLastScreen(browser, page) {
  if (page && !page.isClosed()) {
    const screen = await page.evaluate(describeScreen).catch(() => undefined);
    console.log(`last screen ${JSON.stringify(screen) ?? 'unavailable'}`);
  }
  await browser.close();
}

export async function withScreen(page, step) {
  try {
    return await step();
  } catch (error) {
    const screen = await page.evaluate(describeScreen).catch(() => undefined);
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`${message}\nScreen on failure: ${JSON.stringify(screen) ?? 'unavailable'}`, {
      cause: error,
    });
  }
}

export function countDraws() {
  window.__draws = 0;
  window.__drawAt = [];
  for (const name of [
    'drawElements',
    'drawArrays',
    'drawElementsInstanced',
    'drawArraysInstanced',
  ]) {
    const original = WebGL2RenderingContext.prototype[name];
    WebGL2RenderingContext.prototype[name] = function (...args) {
      window.__draws++;
      const now = performance.now();
      if (now - (window.__drawAt.at(-1) ?? -Infinity) > 4) window.__drawAt.push(now);
      return original.apply(this, args);
    };
  }
}

export async function frozenPage(context, time) {
  const page = await context.newPage();
  await page.clock.setFixedTime(time);
  return page;
}

function fixDate(at) {
  const Real = Date;
  class Fixed extends Real {
    constructor(...args) {
      super(...(args.length ? args : [at]));
    }
    static now() {
      return at;
    }
  }
  globalThis.Date = Fixed;
}

export async function fixedDatePage(context, time) {
  await addSiteScript(context, fixDate, time.getTime());
  return context.newPage();
}

export const mobilePage = fixedDatePage;

export async function recordState(page, name) {
  const attribute = `data-app-${name}`;
  await page.evaluate((watched) => {
    const values = [];
    (window.__recordedStates ??= {})[watched] = values;
    new MutationObserver(() => values.push(document.documentElement.getAttribute(watched))).observe(
      document.documentElement,
      { attributes: true, attributeFilter: [watched] },
    );
  }, attribute);
  return () =>
    page.evaluate(
      (watched) => [
        ...window.__recordedStates[watched],
        document.documentElement.getAttribute(watched),
      ],
      attribute,
    );
}
