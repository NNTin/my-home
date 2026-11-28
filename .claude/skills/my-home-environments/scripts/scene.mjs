export const SCENE = 'canvas:not(.sakuga-fx):not(.back):not(.art)';

export async function loadingScreenGone(page, timeout = 30_000) {
  await page.waitForSelector('#boot', { state: 'detached', timeout });
}

export function missedTouches(elements, min) {
  const [W, H] = [document.documentElement.clientWidth, document.documentElement.clientHeight];
  const scroll = [window.scrollX, window.scrollY];
  const small = elements
    .filter((e) => e.getClientRects().length > 0)
    .map((e) => {
      const owner = e.getRootNode().host ?? e;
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
      const name = owner.getAttribute('label') ?? e.getAttribute('aria-label') ?? e.textContent;
      return { name, missed, r };
    })
    .filter((e) => e.missed.length > 0)
    .map((e) => `${e.name.trim()} ${Math.round(e.r.width)}x${Math.round(e.r.height)}`);
  window.scrollTo(scroll[0], scroll[1]);
  return small;
}
