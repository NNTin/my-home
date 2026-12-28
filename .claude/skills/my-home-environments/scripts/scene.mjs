import { TIMEOUT } from './timeouts.mjs';

export const SCENE = 'canvas:not(.sakuga-fx):not(.back):not(.art)';

export async function loadingScreenGone(page, timeout = 30_000) {
  await page.waitForSelector('#boot', { state: 'detached', timeout });
}

export async function waitForViewerSurface(page, timeout = TIMEOUT.PAGE) {
  try {
    await Promise.all([page.waitForSelector(SCENE, { timeout }), loadingScreenGone(page, timeout)]);
  } catch (error) {
    const state = await page
      .evaluate(
        (selector) => ({
          boot: document.documentElement.dataset.appBoot,
          session: document.documentElement.dataset.appSession,
          viewer: document.querySelector('.viewer') !== null,
          status: document
            .querySelector('.app [aria-label="Status"]')
            ?.textContent?.trim()
            .slice(0, 200),
          canvases: [...document.querySelectorAll(selector)].map((canvas) => ({
            width: canvas.clientWidth,
            height: canvas.clientHeight,
            visibility: window.getComputedStyle(canvas).visibility,
          })),
        }),
        SCENE,
      )
      .catch(() => undefined);
    throw new Error(
      `${error.message}\nViewer on timeout: ${JSON.stringify(state) ?? 'unavailable'}`,
      { cause: error },
    );
  }
}

export function missedTouches(elements, min) {
  const [W, H] = [document.documentElement.clientWidth, document.documentElement.clientHeight];
  const scroll = [window.scrollX, window.scrollY];
  const small = elements
    .filter((e) => e.getClientRects().length > 0)
    .map((e) => {
      const owner = e.getRootNode().host ?? e;
      const scrolled = [];
      for (
        let at = e.parentElement ?? e.getRootNode().host;
        at;
        at = at.parentElement ?? at.getRootNode().host
      )
        scrolled.push([at, at.scrollLeft, at.scrollTop]);
      e.scrollIntoView({ block: 'center', inline: 'center' });
      const r = e.getBoundingClientRect();
      const [cx, cy] = [r.x + r.width / 2, r.y + r.height / 2];
      const [w, h] = [Math.max(r.width, min) / 2 - 1, Math.max(r.height, min) / 2 - 1];
      const missed = [
        [cx - w, cy],
        [cx + w, cy],
        [cx, cy - h],
        [cx, cy + h],
        [cx, cy],
      ].filter(([x, y]) => {
        const hit = document.elementFromPoint(
          Math.min(Math.max(x, 0), W - 1),
          Math.min(Math.max(y, 0), H - 1),
        );
        return !(hit && (hit === owner || owner.contains(hit)));
      });
      for (const [at, left, top] of scrolled) {
        at.scrollLeft = left;
        at.scrollTop = top;
      }
      const name = owner.getAttribute('label') ?? e.getAttribute('aria-label') ?? e.textContent;
      return { name, missed, r };
    })
    .filter((e) => e.missed.length > 0)
    .map((e) => `${e.name.trim()} ${Math.round(e.r.width)}x${Math.round(e.r.height)}`);
  window.scrollTo(scroll[0], scroll[1]);
  return small;
}

export async function missedTouchAtRest(locator, min) {
  await locator.page().waitForFunction(
    (element) => {
      for (let node = element; node; node = node.parentElement ?? node.getRootNode().host)
        if (node.tagName === 'SAKUGA-PANEL') return !node.style.transform;
      return true;
    },
    await locator.elementHandle(),
    { timeout: TIMEOUT.REACTS },
  );
  return locator.evaluate((element, size) => {
    const owner = element.getRootNode().host ?? element;
    const r = element.getBoundingClientRect();
    const [cx, cy] = [r.x + r.width / 2, r.y + r.height / 2];
    const [w, h] = [Math.max(r.width, size) / 2 - 1, Math.max(r.height, size) / 2 - 1];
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
  }, min);
}
