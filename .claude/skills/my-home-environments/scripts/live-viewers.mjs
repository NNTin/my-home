import { atDoor, doorRoutes } from './brightness.mjs';
import { enterWalk, open, viewerContext } from './live-pages.mjs';
import { letGo, moveOnMap, stairOf } from './live-walker.mjs';
import { launch } from './browser.mjs';
import { profiled } from './page-profile.mjs';
import { traceExit } from './live-exit-trace.mjs';
import {
  pageVerdict,
  peerTrace,
  readFullRoster,
  readLiveStates,
  rosterTrace,
  rosterVerdict,
  watchLeases,
} from './live-roster-trace.mjs';
import { clickProbe, exitTiming } from './live-exit-timing.mjs';
import budgets from './nightly-budgets.json' with { type: 'json' };
import { timed } from './parts.mjs';
import { TIMEOUT } from './timeouts.mjs';
import { figure, figureCondition, figureStill, stateIs, until } from './waits.mjs';

const NEAR = 0.05;
const WALKED_M = 0.25;
const LIVE_WRITE = /\/live\/leases/;
const GONE = "live: leaving Walk to B's stream saying gone";
const GONE_MS = budgets.absolute[GONE];

const exitVerdict = (stopped, gone) => {
  if (stopped !== null && stopped <= GONE_MS) return 'in time';
  if (gone && gone.reason === 'removed' && gone.at <= GONE_MS) return 'gone on time, marker late';
  return 'gone late';
};

const readRoster = () =>
  [
    ...document.querySelectorAll(
      '[data-testid=live-roster] li:not([data-quality=last-known]):not([data-category=agent])',
    ),
  ].map((li) => {
    const [tx, tz, tyaw] = (li.dataset.to ?? '').split(' ');
    return {
      id: li.dataset.entity,
      x: Number(li.dataset.x),
      y: Number(li.dataset.y),
      z: Number(li.dataset.z),
      yaw: li.dataset.yaw === '' ? null : Number(li.dataset.yaw),
      level: li.dataset.level,
      shown: li.dataset.shown,
      to: { x: Number(tx), z: Number(tz), yaw: tyaw === '' ? null : Number(tyaw) },
    };
  });

const rosterIs = (predicate) => `(() => {
  const roster = (${readRoster})();
  return (${predicate})(roster);
})()`;

const leaveWalk = (page) => page.getByRole('button', { name: 'Exit to Orbit' }).click();

const SLICE_MS = 3000;

async function shownAt(viewer, walker, from) {
  const deadline = performance.now() + TIMEOUT.REACTS;
  for (;;) {
    await figureStill(walker);
    const at = await figure(walker);
    const left = Math.max(1, Math.round(deadline - performance.now()));
    const reached = await until(
      viewer,
      'the marker to reach where the walker stopped',
      rosterIs(
        `(list) => list.some((e) => Math.abs(e.to.x - ${at.x}) <= ${NEAR} && Math.abs(e.to.z - ${at.z}) <= ${NEAR})`,
      ),
      undefined,
      { timeout: Math.max(1000, Math.min(left, SLICE_MS)), show: readRoster, polling: 100 },
    ).then(
      () => true,
      (error) => {
        if (left <= SLICE_MS) throw error;
        return false;
      },
    );
    if (reached) return { at, ms: Math.round(performance.now() - from) };
  }
}

const leasesOf = new WeakMap();
const peerOf = new WeakMap();

async function otherPage(page, from) {
  const peer = peerOf.get(page);
  if (!peer) return '';
  const states = await peer.evaluate(readLiveStates).catch(() => null);
  return `; ${peerTrace(states, leasesOf.get(peer) ?? [], from)}`;
}

const sampleRoster = (page) =>
  page.evaluate(`(() => {
  const read = ${readFullRoster};
  clearInterval(window.__rosterSampler);
  window.__rosterSamples = [read()];
  window.__rosterSampler = setInterval(() => window.__rosterSamples.push(read()), 100);
})()`);

const takeSamples = (page) =>
  page
    .evaluate(() => {
      clearInterval(window.__rosterSampler);
      return window.__rosterSamples ?? [];
    })
    .catch(() => []);

async function markers(page, count, from) {
  const started = Date.now();
  const origin = started - (performance.now() - from);
  const deadline = started + TIMEOUT.REACTS;
  const what = `${count} marker(s) left`;
  const trace = (samples) => rosterTrace(samples, leasesOf.get(page) ?? [], started);
  await sampleRoster(page);
  try {
    await until(
      page,
      `the page to show ${what} or pass ${TIMEOUT.REACTS} ms`,
      pageVerdict(count, deadline),
      undefined,
      {
        timeout: TIMEOUT.APPEARS,
        show: readRoster,
        polling: 100,
      },
    );
  } catch (error) {
    const taken = await takeSamples(page);
    throw new Error(`${error.message}; ${trace(taken)}${await otherPage(page, started)}`, {
      cause: error,
    });
  }
  const samples = await takeSamples(page);
  const verdict = rosterVerdict(samples, count, deadline);
  if (verdict?.reached) return Math.round(verdict.at - origin);
  const shown = await page.evaluate(readRoster).catch(() => 'unreadable');
  throw new Error(
    `waited ${TIMEOUT.REACTS} ms for ${what}; it was ${JSON.stringify(shown)}; ${trace(samples)}${await otherPage(page, started)}`,
  );
}

async function shares(page, who, from) {
  await stateIs(page, 'share', 'sharing', {
    what: `${who}'s Walk to share its position`,
    timeout: TIMEOUT.APPEARS,
  });
  console.log(
    `      (${who}'s Walk shares ${Math.round(performance.now() - from)} ms after it was entered)`,
  );
}

async function walked(walker, from) {
  return until(
    walker,
    'A to walk away from where it stood',
    figureCondition(
      (now, [x, z, far]) => Math.hypot(now.x - x, now.z - z) > far,
      [from.x, from.z, WALKED_M],
    ),
    undefined,
    { timeout: TIMEOUT.REACTS, polling: 100 },
  ).then(
    () => true,
    () => false,
  );
}

async function walkAndWatch(check, { walker, watcher }) {
  const from = await figure(walker);
  const box = await walker.locator('.joystick').boundingBox();
  await walker.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await walker.mouse.down();
  await walker.mouse.move(box.x + box.width / 2, box.y + box.height / 2 - 30);
  await walked(walker, from);
  await letGo(walker, box);
  await figureStill(walker);
  const stood = performance.now();
  const seen = await shownAt(watcher, walker, stood).catch(() => null);
  check(
    'B sees where the walk stopped',
    seen !== null,
    seen ? `${seen.ms} ms after A stood still` : 'never',
  );
  timed('live: a walk that stopped to its marker on B', [seen?.ms]);
}

async function moveAndWatch(check, { walker }) {
  const start = await figure(walker);
  const stair = await stairOf(walker, start.level);
  if (!stair) {
    check('a stair leads up from where the walker is', false, start.level);
    return;
  }
  const [first, second = first] = stair.centres;
  const foot = [first[0] - (second[0] - first[0]) * 2, first[1] - (second[1] - first[1]) * 2];
  await moveOnMap(walker, [first, foot]);
  const sideways = await walker.evaluate(() => document.querySelector('.app')?.scrollLeft ?? 0);
  check(
    "a Move on the map leaves the phone's view where it was",
    sideways === 0,
    `scrolled ${sideways} px sideways`,
  );
}

function checkResumed(check, { walked, sent, byB }) {
  const shown = sent !== null && byB !== null ? byB - sent : null;
  timed('live: the first write after the cut to its marker on B', [shown]);
  check(
    'after its writes were cut, A writes again at once and the first viewer shows where A is',
    walked && shown !== null,
    `A ${walked ? 'walked' : 'did not walk'} ${WALKED_M} m during the cut; its first write after ${sent ?? 'never'} ms, B showed it ${shown ?? 'never'} ms after that write`,
  );
}

export async function checkViewers(check, { base, host, token, homeId, model }) {
  const [route] = doorRoutes(model);
  if (!route) return check('the home has an inner door to walk through', false);
  const from = atDoor(route, -0.9);
  const session = {
    homeId,
    view: 'first',
    mode: 'manual',
    figure: {
      x: from[0],
      y: route.y,
      z: from[1],
      levelId: route.levelId,
      yaw: route.yaw,
      pitch: 0,
    },
  };
  const writes = [];
  const [phone, desktop] = await Promise.all([launch(), launch()]);
  try {
    const b = await viewerContext(desktop, { host, token, writes });
    const watcherLeases = watchLeases(b.context);
    const watcher = await open(b.context, base, homeId, false);
    leasesOf.set(watcher, watcherLeases);
    const a = await viewerContext(phone, { host, token, phone: true, session, writes });
    const walkerLeases = watchLeases(a.context);
    const walker = await open(a.context, base, homeId, true);
    leasesOf.set(walker, walkerLeases);
    peerOf.set(walker, watcher).set(watcher, walker);
    const asked = performance.now();
    const appeared = await markers(watcher, 1, asked);
    check('B sees the walker as soon as A walks', appeared <= TIMEOUT.REACTS, `${appeared} ms`);
    await walkAndWatch(check, { walker, watcher });
    await moveAndWatch(check, { walker });

    const watcherEntered = performance.now();
    await enterWalk(watcher, base, homeId);
    await shares(watcher, 'B', watcherEntered);
    await markers(walker, 1, performance.now());
    await markers(watcher, 1, performance.now());
    const [walkerId] = (await watcher.evaluate(readRoster)).map((entry) => entry.id);
    const trace = await traceExit({ walker, watcher, homeId });
    await trace.ready();
    const probe = await clickProbe(walker);
    const called = trace.begin();
    const released = walker
      .waitForRequest(
        (request) =>
          request.method() === 'DELETE' && LIVE_WRITE.test(new URL(request.url()).pathname),
        { timeout: TIMEOUT.REACTS },
      )
      .then(
        () => performance.now(),
        () => null,
      );
    await leaveWalk(walker);
    const stopped = await markers(watcher, 0, called).catch(() => null);
    const releasedAt = await released;
    const { gone, busiest } = await trace.end(walkerId);
    const { click, frames } = await probe.read();
    console.log(
      "      (leaving Walk: the lines above count from the click() call, the check's line from A's click event)",
    );
    const exit = exitTiming({
      called,
      click,
      frames,
      stopped: stopped === null ? null : called + stopped,
      gone: gone && { ...gone, at: called + gone.at },
      released: releasedAt,
    });
    const verdict = exitVerdict(exit.stopped, exit.gone);
    const said = exit.gone ? `${exit.gone.reason} at ${exit.gone.at} ms` : 'no gone';
    const slow = exit.slow.length ? `; slow: ${exit.slow.join(', ')}` : '';
    check(
      "leaving Walk removes A's marker",
      exit.stopped !== null && verdict !== 'gone late',
      `${verdict}: B's marker gone ${exit.stopped ?? 'never'} ms after A's click event; B's stream: ${said} (budget ${GONE_MS} ms); A sent its release ${exit.released ?? 'never'} ms after the click event; the click event came ${exit.clickAfter ?? 'never'} ms after the click() call, A's longest frame gap ${exit.gap} ms; B's longest task ${busiest} ms${slow}`,
    );
    timed(GONE, [exit.gone?.reason === 'removed' ? exit.gone.at : null]);
    const entered = performance.now();
    const leased = walker
      .waitForResponse(
        (response) =>
          response.request().method() === 'POST' &&
          /\/live\/leases$/.test(new URL(response.url()).pathname),
        { timeout: TIMEOUT.REACTS },
      )
      .then(
        (response) =>
          `answered ${response.status()} ${Math.round(performance.now() - entered)} ms after A entered Walk`,
        () => 'not answered',
      );
    await profiled(
      walker,
      'entering Walk again (A)',
      async () => [true],
      () => enterWalk(walker, base, homeId),
    );
    const back = await shares(walker, 'A', entered)
      .then(() => markers(watcher, 1, entered))
      .catch((error) => error);
    const seen = typeof back === 'number';
    check(
      'B sees A again after A walks again',
      seen,
      `${seen ? `${back} ms` : `never: ${back.message}`}; A's lease request ${await leased}`,
    );

    const from = await figure(walker);
    a.state.dropping = true;
    const box = await walker.locator('.joystick').boundingBox();
    await walker.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await walker.mouse.down();
    await walker.mouse.move(box.x + box.width / 2 - 20, box.y + box.height / 2 - 30);
    await walker.locator('.walk-share-notice').waitFor({ timeout: TIMEOUT.REACTS });
    const moved = await walked(walker, from);
    await letGo(walker, box);
    await figureStill(walker);
    a.state.dropping = false;
    const restored = performance.now();
    const firstWrite = walker
      .waitForRequest(
        (request) => request.method() !== 'GET' && LIVE_WRITE.test(new URL(request.url()).pathname),
        { timeout: TIMEOUT.REACTS },
      )
      .then(
        () => Math.round(performance.now() - restored),
        () => null,
      );
    const at = await figure(walker);
    const byB = until(
      watcher,
      'A where it stopped',
      rosterIs(
        `(list) => list.length === 1 && Math.abs(list[0].to.x - ${at.x}) <= ${NEAR} && Math.abs(list[0].to.z - ${at.z}) <= ${NEAR}`,
      ),
      undefined,
      { timeout: TIMEOUT.REACTS, polling: 100 },
    ).then(
      () => Math.round(performance.now() - restored),
      () => null,
    );
    const [shownByB, sent] = await Promise.all([byB, firstWrite]);
    checkResumed(check, { walked: moved, sent, byB: shownByB });

    b.state.dropping = true;
    const cut = performance.now();
    const left = await markers(walker, 0, cut).catch(() => null);
    await b.context.close();
    check("B's marker leaves after an abrupt disconnect", left !== null, `${left ?? 'never'} ms`);
    timed("live: B's connection cut to its marker gone on A", [left]);
    check('nothing but the feed was written', writes.length === 0, writes.join(', '));
  } finally {
    await Promise.all([phone.close(), desktop.close()]);
  }
}
