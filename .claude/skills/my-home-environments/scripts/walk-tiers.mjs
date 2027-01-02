import { admittedAt, firstFrames, gpuBetween, gpuTold, movesSince } from './move-counters.mjs';

export const FAST = 'moving/fast';

export function walkTiers(samples) {
  const first = samples.findIndex((s) => s.mark === FAST);
  const walking = first < 0 ? [] : samples.slice(first);
  const counts = new Map();
  for (const { mark } of samples) counts.set(mark, (counts.get(mark) ?? 0) + 1);
  const held = new Set(samples.flatMap((s) => (s.held ? s.held.split(' ') : [])));
  return {
    ok: walking.length > 0 && walking.every((s) => s.mark === FAST),
    counts,
    firstFastMs: first < 0 ? undefined : samples[first].at,
    walkMs: samples.length > 0 ? samples[samples.length - 1].at : undefined,
    held: [...held].sort(),
  };
}

const ms = (value) => (typeof value === 'number' ? `${Math.round(value)} ms` : '?');

const change = (before, after, key) =>
  typeof before?.[key] === 'number' && typeof after?.[key] === 'number'
    ? `+${after[key] - before[key]}`
    : '?';

export function walkTiersDetail(tiers, before, after) {
  const counts = [...tiers.counts].map(([mark, n]) => `${mark} ×${n}`).join(', ') || 'no marks';
  const first =
    tiers.firstFastMs === undefined
      ? `no fast frame in ${ms(tiers.walkMs)} of walking`
      : `the first fast frame after ${ms(tiers.firstFastMs)} of ${ms(tiers.walkMs)}`;
  const perf = after
    ? `frames ${change(before, after, 'frames')}, held frames ${change(before, after, 'heldFrames')}, ` +
      `compile runs ${change(before, after, 'compileRuns')}, last still ${ms(after.stillMs)} ` +
      `(${after.stills ?? '?'} stills), median frame ${ms(after.medianFrameMs)}, ` +
      `GPU time of a frame ${gpuTold(gpuBetween(before?.gpu, after.gpu))}`
    : 'no perf readout';
  const held = tiers.held.length > 0 ? `held by ${tiers.held.join(', ')}` : 'held by nothing';
  return `${counts}; ${first}; ${held}; ${perf}`;
}

export function walkVerdict(samples, before, after) {
  const tiers = walkTiers(samples);
  const detail = walkTiersDetail(tiers, before, after);
  const moves = movesSince(before, after);
  if (moves === undefined)
    return { ok: tiers.ok, detail: `${detail}; a build before the move counters: the window kept` };
  const first = firstFrames(moves, 'fast');
  const from = moves[0] && admittedAt(moves[0]);
  const late = samples.filter((s) => from !== undefined && s.t >= from && s.mark !== FAST);
  const stayed = late.length ? `; after its first frame ${late[0].mark}` : '';
  return { ok: first.ok && late.length === 0, detail: `${detail}; ${first.detail}${stayed}` };
}

const perfOf = (page) => page.evaluate(() => window.__myHomePerf?.());

export async function walkStarts(page) {
  const before = await perfOf(page);
  await page.evaluate(() => {
    const from = performance.now();
    window.__marks = [];
    window.__markTier = (selector) => {
      const scene = document.querySelector(selector);
      window.__marks.push({
        at: performance.now() - from,
        t: performance.now(),
        mark: `${scene?.dataset.frame}/${scene?.dataset.tier}`,
        held: document.documentElement.getAttribute('data-app-held') ?? '',
      });
    };
  });
  return before;
}

export async function walkEnds(page, before) {
  const samples = await page.evaluate(() => window.__marks);
  return walkVerdict(samples, before, await perfOf(page));
}
