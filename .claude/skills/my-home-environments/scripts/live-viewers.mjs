import { atDoor, doorRoutes } from './brightness.mjs';
import { enterWalk, open, viewerContext } from './live-pages.mjs';
import { letGo, moveOnMap, stairOf } from './live-walker.mjs';
import { launch } from './browser.mjs';
import { TIMEOUT } from './timeouts.mjs';
import { figure, figureCondition, figureStill, until } from './waits.mjs';

const SHOWS_WITHIN_MS = 500;
const GONE_WITHIN_MS = 6000;
const STOPPED_WITHIN_MS = 1500;
const NEAR = 0.05;
const WALKED_M = 0.25;
const LIVE_WRITE = /\/live\/leases/;

const readRoster = () =>
  [...document.querySelectorAll('[data-testid=live-roster] li')].map((li) => {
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

const share = (page) => page.getByRole('button', { name: 'Share position' }).click();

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

async function markers(page, count, from) {
  await until(
    page,
    `${count} marker(s) left`,
    rosterIs(`(list) => list.length === ${count}`),
    undefined,
    {
      timeout: TIMEOUT.REACTS,
      show: readRoster,
      polling: 100,
    },
  );
  return Math.round(performance.now() - from);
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
  const release = performance.now();
  await figureStill(walker);
  const seen = await shownAt(watcher, walker, release);
  check(
    `B sees the walk within ${SHOWS_WITHIN_MS} ms of the move`,
    seen.ms <= SHOWS_WITHIN_MS,
    `${seen.ms} ms after the pad was let go`,
  );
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
  check(
    `after its writes were cut, A writes again at once and the first viewer shows where A is within ${SHOWS_WITHIN_MS} ms of that write`,
    walked && shown !== null && shown <= SHOWS_WITHIN_MS,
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
    const watcher = await open(b.context, base, homeId, false);
    const a = await viewerContext(phone, { host, token, phone: true, session, writes });
    const walker = await open(a.context, base, homeId, true);
    const asked = performance.now();
    await share(walker);
    const appeared = await markers(watcher, 1, asked);
    check('B sees the walker as soon as A shares', appeared <= TIMEOUT.REACTS, `${appeared} ms`);
    await walkAndWatch(check, { walker, watcher });
    await moveAndWatch(check, { walker });

    await enterWalk(watcher, base, homeId);
    await share(watcher);
    await markers(walker, 1, performance.now());
    const stop = performance.now();
    await share(walker);
    const stopped = await markers(watcher, 0, stop);
    check(
      `stopping removes A's marker within ${STOPPED_WITHIN_MS} ms`,
      stopped <= STOPPED_WITHIN_MS,
      `${stopped} ms`,
    );
    await share(walker);
    await markers(watcher, 1, performance.now());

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
    const left = await markers(walker, 0, cut);
    await b.context.close();
    check(
      `B's marker leaves within ${GONE_WITHIN_MS} ms of an abrupt disconnect`,
      left <= GONE_WITHIN_MS,
      `${left} ms`,
    );
    check('nothing but the feed was written', writes.length === 0, writes.join(', '));
  } finally {
    await Promise.all([phone.close(), desktop.close()]);
  }
}
