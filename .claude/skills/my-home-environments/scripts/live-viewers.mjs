import { atDoor, crossed, doorRoutes } from './brightness.mjs';
import { enterWalk, open, reloadViewer, streamLog, viewerContext } from './live-pages.mjs';
import { cpuProfile } from './page-profile.mjs';
import { letGo, moveOnMap, stairOf, steer } from './live-walker.mjs';
import { launch } from './browser.mjs';
import { TIMEOUT } from './timeouts.mjs';
import { figure, figureCondition, figureStill, stateIs, until } from './waits.mjs';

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

const roster = (page) => page.evaluate(readRoster);

const rosterIs = (predicate) => `(() => {
  const roster = (${readRoster})();
  return (${predicate})(roster);
})()`;

const record = (page) =>
  page.evaluate(`(() => {
    const read = ${readRoster};
    const track = [];
    globalThis.__liveTrack = track;
    new MutationObserver(() => {
      const [first] = read();
      if (first) track.push({ t: performance.now(), ...first });
    }).observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['data-x', 'data-z', 'data-yaw', 'data-y'],
    });
  })()`);

const track = (page) => page.evaluate(() => globalThis.__liveTrack ?? []);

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

async function walkAndWatch(check, { walker, watcher, route }) {
  await record(watcher);
  const release = await steer(walker, atDoor(route, 1.2));
  await figureStill(walker);
  const seen = await shownAt(watcher, walker, release);
  check(
    `B sees the walk within ${SHOWS_WITHIN_MS} ms of the move`,
    seen.ms <= SHOWS_WITHIN_MS,
    `${seen.ms} ms after the pad was let go`,
  );
  const path = await track(watcher);
  check(
    'B sees the marker pass the doorway',
    crossed(route, path) >= 1,
    `${path.length} samples, from ${path[0]?.x?.toFixed(2)},${path[0]?.z?.toFixed(2)}`,
  );
  const before = (await figure(walker)).yaw;
  const box = await walker.locator('.joystick').boundingBox();
  await walker.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await walker.mouse.down();
  await walker.mouse.move(box.x + box.width / 2 + 40, box.y + box.height / 2);
  await until(
    walker,
    'the walker to turn',
    figureCondition((f, was) => Math.abs(f.yaw - was) > 0.8, before),
  );
  await letGo(walker, box);
  await figureStill(walker);
  const turned = await figure(walker);
  await until(
    watcher,
    'the marker to turn with the walker',
    rosterIs(
      `(list) => list.some((e) => e.to.yaw !== null && Math.abs(e.to.yaw - ${turned.yaw}) < 0.01)`,
    ),
    undefined,
    { timeout: TIMEOUT.REACTS, show: readRoster, polling: 100 },
  );
  check('B sees the marker turn', true, `${before.toFixed(2)} → ${turned.yaw.toFixed(2)} rad`);
}

async function stairAndWatch(check, { walker, watcher }) {
  const start = await figure(walker);
  const stair = await stairOf(walker, start.level);
  if (!stair) {
    check('a stair leads up from where the walker is', false, start.level);
    return;
  }
  const [first, second = first] = stair.centres;
  const foot = [first[0] - (second[0] - first[0]) * 2, first[1] - (second[1] - first[1]) * 2];
  await record(watcher);
  const from = (await roster(watcher))[0];
  await moveOnMap(walker, [first, foot]);
  const placed = await figure(walker);
  const sideways = await walker.evaluate(() => document.querySelector('.app')?.scrollLeft ?? 0);
  check(
    "a Move on the map leaves the phone's view where it was",
    sideways === 0,
    `scrolled ${sideways} px sideways`,
  );
  await shownAt(watcher, walker, performance.now());
  const jump = (await track(watcher)).filter(
    (s) =>
      Math.hypot(s.x - from.x, s.z - from.z) > 0.3 &&
      Math.hypot(s.x - placed.x, s.z - placed.z) > 0.3,
  );
  const moved = Math.hypot(placed.x - from.x, placed.z - from.z);
  const at = (p) => `${p.x.toFixed(2)},${p.z.toFixed(2)}`;
  check(
    'a Move on the map snaps the marker instead of sliding',
    jump.length === 0,
    `${jump.length} samples between on a move of ${moved.toFixed(2)} m from ${at(from)} to ${at(placed)}` +
      (jump.length ? `: ${jump.map((p) => `${at(p)} at ${Math.round(p.t)}`).join(', ')}` : ''),
  );
  const last = stair.centres.at(-1);
  const before = stair.centres.at(-2) ?? first;
  const beyond = [last[0] + (last[0] - before[0]) * 3, last[1] + (last[1] - before[1]) * 3];
  for (const pass of [1, 2]) {
    for (const point of [...stair.centres, beyond]) {
      await steer(walker, point);
      if ((await figure(walker)).level === stair.to) break;
    }
    if (pass === 2 || (await figure(walker)).level === stair.to) break;
    console.log(`      (the walker did not reach ${stair.to}: steering up the stair again)`);
  }
  await figureStill(walker);
  const top = await figure(walker);
  await shownAt(watcher, walker, performance.now());
  await until(
    watcher,
    "the marker to reach the walker's level",
    rosterIs(`(list) => list.some((e) => e.level === ${JSON.stringify(top.level)})`),
    undefined,
    { timeout: TIMEOUT.REACTS, show: readRoster, polling: 100 },
  ).catch((error) => console.log(`      (${error.message.split('\n')[0]})`));
  await stateIs(watcher, 'live', ['still', undefined], { what: "B's markers to stop gliding" });
  const [marker] = await roster(watcher);
  check(
    'B sees the marker follow the stair up to the next level',
    top.level === stair.to && marker?.level === stair.to && marker.y > placed.y + 1,
    `${placed.y.toFixed(2)} → ${marker?.y?.toFixed(2)} m on ${marker?.level}, shown ${marker?.shown}; ` +
      `the walker at ${top.x.toFixed(2)},${top.z.toFixed(2)} on ${top.level}, the stair from ` +
      `${first.map((v) => v.toFixed(2)).join(',')} to ${last.map((v) => v.toFixed(2)).join(',')}`,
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
  const browser = await launch();
  try {
    const b = await viewerContext(browser, { host, token, writes });
    const watcher = await open(b.context, base, homeId, false);
    check('B sees nobody before anyone shares', (await roster(watcher)).length === 0);
    const a = await viewerContext(browser, { host, token, phone: true, session, writes });
    const walker = await open(a.context, base, homeId, true);
    const asked = performance.now();
    await share(walker);
    const appeared = await markers(watcher, 1, asked);
    check('B sees the walker as soon as A shares', appeared <= TIMEOUT.REACTS, `${appeared} ms`);
    check('A does not see itself', (await roster(walker)).length === 0);
    await walkAndWatch(check, { walker, watcher, route });
    await stairAndWatch(check, { walker, watcher });

    await enterWalk(watcher, base, homeId);
    await share(watcher);
    await markers(walker, 1, performance.now());
    const [seenByA] = await roster(walker);
    const [seenByB] = await roster(watcher);
    check(
      'both share: each sees the other once and never itself',
      (await roster(walker)).length === 1 &&
        (await roster(watcher)).length === 1 &&
        seenByA?.id !== seenByB?.id,
    );

    const c = await viewerContext(browser, { host, token, writes });
    const late = await open(c.context, base, homeId, false);
    await markers(late, 2, performance.now());
    const atA = await figure(walker);
    const atB = await figure(watcher);
    const near = (list, f) => list.some((e) => Math.hypot(e.to.x - f.x, e.to.z - f.z) <= NEAR);
    const joined = await roster(late);
    check('a late joiner sees both where they are now', near(joined, atA) && near(joined, atB));

    const stop = performance.now();
    await share(walker);
    const stopped = await markers(late, 1, stop);
    check(
      `stopping removes A's marker within ${STOPPED_WITHIN_MS} ms`,
      stopped <= STOPPED_WITHIN_MS,
      `${stopped} ms`,
    );
    await share(walker);
    await markers(late, 2, performance.now());
    check(
      'sharing again shows A once',
      (await roster(late)).length === 2 && (await roster(watcher)).length === 1,
    );

    const logs = { B: await streamLog(watcher), C: await streamLog(late) };
    const profileC = await cpuProfile(late);
    const cutAt = performance.timeOrigin + performance.now();
    const startedAt = await figure(walker);
    a.state.dropping = true;
    const box = await walker.locator('.joystick').boundingBox();
    await walker.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await walker.mouse.down();
    await walker.mouse.move(box.x + box.width / 2 - 20, box.y + box.height / 2 - 30);
    await walker.locator('.walk-share-notice').waitFor({ timeout: TIMEOUT.REACTS });
    const walked = await until(
      walker,
      'A to walk away from where its writes were cut',
      figureCondition(
        (now, [x, z, far]) => Math.hypot(now.x - x, now.z - z) > far,
        [startedAt.x, startedAt.z, WALKED_M],
      ),
      undefined,
      { timeout: TIMEOUT.REACTS, polling: 100 },
    ).then(
      () => true,
      () => false,
    );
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
    const seenBy = (page, count) =>
      until(
        page,
        `A where it stopped, among ${count} marker(s)`,
        rosterIs(
          `(list) => list.length === ${count} && list.filter((e) => Math.abs(e.to.x - ${at.x}) <= ${NEAR} && Math.abs(e.to.z - ${at.z}) <= ${NEAR}).length === 1`,
        ),
        undefined,
        { timeout: TIMEOUT.REACTS, polling: 100 },
      ).then(
        () => Math.round(performance.now() - restored),
        () => null,
      );
    const [byB, byC, sent] = await Promise.all([seenBy(watcher, 1), seenBy(late, 2), firstWrite]);
    checkResumed(check, { walked, sent, byB });
    const hotC = await profileC((url) =>
      watcher.evaluate((u) => fetch(u).then((r) => r.text()), url),
    );
    if (byC === null || byC > 2 * SHOWS_WITHIN_MS) {
      const end = performance.timeOrigin + performance.now();
      const line = (entries, show) => entries.map(show).join(' ') || '-';
      console.log(
        `      (C was slow; times in ms from the cut, A's writes restored at ${Math.round(performance.timeOrigin + restored - cutAt)}, A at ${JSON.stringify(await figure(walker))}, C's roster ${JSON.stringify(await roster(late))})`,
      );
      for (const [name, log] of Object.entries(logs)) {
        const { network, applied, feed, long, linkedBefore, lastBefore, linked } = await log(
          cutAt,
          end,
        );
        console.log(
          `      (${name}: stream ${line(network, (m) => `${m.ms}:${m.type}`)}; applied ${line(applied, (m) => `${m.ms}:#${m.received}`)}; ` +
            `feed ${line(feed, (m) => `${m.ms}:${m.feed}`)}; long tasks ${line(long, (t) => `${t.ms}+${t.took}`)}; ` +
            `programs linked before: ${linkedBefore} (last at ${lastBefore.join(' ')}); then ${line(linked, (l) => `${l.ms}:${l.name}${l.fresh.length ? `[${l.fresh.join(',')}]` : ''}`)})`,
        );
      }
      for (const stack of hotC) console.log(`      (C's CPU: ${stack})`);
      const { linked: linkedC, deleted: deletedC } = await logs.C(
        cutAt,
        performance.timeOrigin + performance.now(),
      );
      console.log(
        `      (C deleted programs: ${deletedC.map(({ ms, size }) => `${ms}:${size}`).join(' ') || '-'})`,
      );
      for (const { ms, size, stack } of deletedC.slice(-3))
        console.log(`      (C deleted ${size} at ${ms} ms from: ${stack.join(' < ')})`);
      for (const { ms, stack } of linkedC.slice(0, 3))
        console.log(`      (C linked at ${ms} ms from: ${stack.join(' < ')})`);
    }
    check(
      'and every other viewer catches up, showing A once',
      byC !== null,
      `C after ${byC ?? 'never'} ms`,
    );

    await reloadViewer(late);
    await markers(late, 2, performance.now());
    check('a viewer that reconnects sees each marker once', (await roster(late)).length === 2);

    b.state.dropping = true;
    const cut = performance.now();
    const left = await markers(late, 1, cut);
    await b.context.close();
    check(
      `B's marker leaves within ${GONE_WITHIN_MS} ms of an abrupt disconnect`,
      left <= GONE_WITHIN_MS,
      `${left} ms`,
    );
    check('A sees B leave too', (await roster(walker)).length === 0);
    check('nothing but the feed was written', writes.length === 0, writes.join(', '));
  } finally {
    await browser.close();
  }
}
