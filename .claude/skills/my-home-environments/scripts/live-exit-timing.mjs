export const CLICK_LATE_MS = 1000;
export const FRAME_STARVED_MS = 250;
export const RELEASE_LATE_MS = 300;
const AFTER_CLICK_MS = 500;

export async function clickProbe(page) {
  const before = performance.now();
  const pageAt = await page.evaluate(() => {
    const probe = { click: undefined, frames: [], done: false };
    window.__liveExitClick = probe;
    const clicked = () => {
      probe.click ??= performance.now();
    };
    window.addEventListener('click', clicked, { capture: true, once: true });
    const frame = () => {
      probe.frames.push(performance.now());
      if (!probe.done) window.requestAnimationFrame(frame);
    };
    window.requestAnimationFrame(frame);
    return performance.now();
  });
  const offset = (before + performance.now()) / 2 - pageAt;
  return {
    read: async () => {
      const { click, frames } = await page.evaluate(() => {
        const probe = window.__liveExitClick;
        probe.done = true;
        return { click: probe.click ?? null, frames: probe.frames };
      });
      return {
        click: click === null ? null : click + offset,
        frames: frames.map((at) => at + offset),
      };
    },
  };
}

export function longestGap(frames, from, to) {
  let gap = 0;
  for (let index = 1; index < frames.length; index++) {
    const [start, end] = [frames[index - 1], frames[index]];
    if (end >= from && start <= to) gap = Math.max(gap, end - start);
  }
  return Math.round(gap);
}

export function exitTiming({ called, click, frames, stopped, gone, released }) {
  const from = click ?? called;
  const since = (at) => (at === null || at === undefined ? null : Math.round(at - from));
  const clickAfter = click === null ? null : Math.round(click - called);
  const gap = longestGap(frames, called, from + AFTER_CLICK_MS);
  const releasedAfter = since(released);
  const slow = [
    (clickAfter === null || clickAfter > CLICK_LATE_MS) && 'click late',
    gap >= FRAME_STARVED_MS && 'frame-starved',
    (releasedAfter === null || releasedAfter > RELEASE_LATE_MS) && 'slow release',
  ].filter(Boolean);
  return {
    clickAfter,
    gap,
    stopped: since(stopped),
    gone: gone ? { ...gone, at: since(gone.at) } : undefined,
    released: releasedAfter,
    slow,
  };
}
