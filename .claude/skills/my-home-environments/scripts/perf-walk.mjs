import { TIMEOUT } from './timeouts.mjs';
import { stateIs } from './waits.mjs';

export const ACTOR_WALK_MS = 90_000;
export const WALK_POLL_MS = 250;

export function traceActors() {
  const read = () => document.documentElement.getAttribute('data-app-actors');
  const log = [{ t: performance.now(), value: read() }];
  const watch = new MutationObserver(() => log.push({ t: performance.now(), value: read() }));
  watch.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-app-actors'],
  });
  window.__actorTrace = {
    end() {
      watch.disconnect();
      delete window.__actorTrace;
      return log;
    },
  };
}

export function orderShortWalk() {
  const at = performance.now();
  return { id: window.__myHomeWalk?.short(), at };
}

export function walkOf(log, orderedAt) {
  const after = log.filter(({ t }) => t >= orderedAt);
  const set = after.find(({ value }) => value === 'moving');
  const rest = set && after.find(({ t, value }) => t > set.t && value === 'still');
  if (!set || !rest) return undefined;
  return { reacted: Math.round(set.t - orderedAt), walked: Math.round(rest.t - orderedAt) };
}

export function walkLine(device, walk, waited, limit = ACTOR_WALK_MS) {
  const page = walk
    ? `set off after ${walk.reacted} ms and was at rest ${walk.walked} ms after the order by the page's clock`
    : "was not seen to set off and rest by the page's clock";
  return `walk   on a ${device}: the actor ${page}; the check waited ${Math.round(waited)} ms of ${limit} ms`;
}

export async function shortWalk(device, page, check) {
  await page.evaluate(traceActors);
  const from = performance.now();
  const { id, at } = await page.evaluate(orderShortWalk);
  check(
    `on a ${device}: the viewer offers its walk probe in perf mode, and a pet at rest takes the short walk`,
    id !== undefined,
  );
  try {
    if (id === undefined) return false;
    await stateIs(page, 'actors', 'moving', {
      what: 'the actor to walk',
      timeout: TIMEOUT.REACTS,
      polling: WALK_POLL_MS,
    });
    await stateIs(page, 'actors', 'still', {
      what: 'the actor to be back at rest',
      timeout: ACTOR_WALK_MS,
      polling: WALK_POLL_MS,
    });
    return true;
  } finally {
    const log = await page.evaluate(() => window.__actorTrace?.end() ?? []).catch(() => []);
    console.log(walkLine(device, walkOf(log, at), performance.now() - from));
  }
}
