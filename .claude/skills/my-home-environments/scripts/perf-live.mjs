import { readTally } from './gl-tally.mjs';
import { apiOf, openStream } from './live-feed-check.mjs';
import { sampleLine, traceMoves } from './live-move-trace.mjs';
import { timed } from './parts.mjs';
import { TIMEOUT } from './timeouts.mjs';
import { reacted, settled, until } from './waits.mjs';

const MOVES = 5;
const KEEP_ALIVE_MS = 1000;
const QUIET_KEEP_ALIVE_MS = 3000;
const EXPIRED_MS = 15_000;

const num = (value) => (typeof value === 'object' && value !== null ? value.value : value);

function centreOf(model) {
  const points = model.rooms.flatMap((room) => room.outline.map((p) => [num(p.x), num(p.z)]));
  const span = (axis) => {
    const values = points.map((point) => point[axis]);
    return (Math.min(...values) + Math.max(...values)) / 2;
  };
  return { x: span(0), z: span(1) };
}

async function share(api, homeId, at) {
  let keepAliveMs = KEEP_ALIVE_MS;
  let alive;
  let stopped = false;
  const lease = await api('POST', `/api/homes/${homeId}/live/leases`, {
    entities: [{ category: 'person', source: 'synthetic' }],
  });
  const [entityId] = lease.entityIds;
  const url = `/api/homes/${homeId}/live/leases/${lease.leaseId}`;
  const headers = { 'x-live-lease': lease.secret };
  let seq = 0;
  let x = at.x;
  let chain = Promise.resolve();
  const arm = () => {
    clearTimeout(alive);
    if (!stopped) alive = setTimeout(() => write().catch(() => {}), keepAliveMs);
  };
  const write = () => {
    let sent = 0;
    chain = chain.then(() => {
      sent = performance.now();
      arm();
      return api(
        'PUT',
        url,
        { seq: seq++, poses: [{ entityId, pose: { position: { x, y: 0, z: at.z }, yaw: 0 } }] },
        headers,
      );
    });
    return chain.then(() => sent);
  };
  await write();
  return {
    entityId,
    move: (to) => {
      x = to;
      return write();
    },
    keepAliveEvery: (ms) => {
      keepAliveMs = ms;
      arm();
    },
    stop: async () => {
      stopped = true;
      clearTimeout(alive);
      await chain.catch(() => {});
    },
  };
}

const roster = (entityId, shown) =>
  `document.querySelector('[data-testid=live-roster] li[data-entity="${entityId}"]${shown ? '[data-shown="true"]' : ''}')`;

async function pageState(page) {
  const { app, perf } = await page.evaluate(() => {
    const p = window.__myHomePerf?.() ?? {};
    return {
      app: Object.fromEntries(
        ['view', 'live', 'actors'].map((name) => [
          name,
          document.documentElement.getAttribute(`data-app-${name}`),
        ]),
      ),
      perf: {
        frames: p.frames,
        held: p.heldFrames,
        compiles: p.compileRuns,
        recent: p.recentFrames,
      },
    };
  });
  return JSON.stringify({ ...app, ...perf });
}

async function diagnose(page, { base, homeId, at, shared, clock }) {
  const say = (line) => console.log(`      (${clock}: ${line})`);
  const move = async (x) => {
    const from = await shared.move(x);
    const seen = await until(
      page,
      'the marker heading to where it was moved',
      `${roster(shared.entityId)}?.dataset.to?.startsWith('${x.toFixed(2)} ') === true`,
      undefined,
      { timeout: TIMEOUT.REACTS, polling: 'raf' },
    ).then(
      () => performance.now() - from,
      () => null,
    );
    return { from, x, seen };
  };
  const still = async () => {
    const asked = performance.now();
    const how = await settled(page, { tier: 'fast', timeout: TIMEOUT.ANSWER }).then(
      () => 'settled',
      () => 'NOT settled',
    );
    say(`${how} after ${Math.round(performance.now() - asked)} ms ${await pageState(page)}`);
  };
  const round = async (name, { read, before } = {}) => {
    const seen = [];
    say(`${name} begins ${await pageState(page)}`);
    for (let index = 1; index <= MOVES; index++) {
      await before?.();
      const moved = await move(at.x + (index % 2 ? 0.5 : -0.5));
      seen.push(moved.seen);
      const said = read
        ? sampleLine((await read([moved]))[0])
        : `roster seen after ${Math.round(moved.seen ?? -1)} ms`;
      say(`${name}, move ${index}: ${said}`);
    }
    say(`${name} ended ${await pageState(page)}`);
    return seen;
  };
  const plain = await round('plain back to back');
  shared.keepAliveEvery(QUIET_KEEP_ALIVE_MS);
  await still();
  const stop = new AbortController();
  const reader = await openStream(base, homeId, stop);
  const read = await traceMoves(page, shared.entityId, reader);
  shared.keepAliveEvery(KEEP_ALIVE_MS);
  await round('traced back to back', { read });
  shared.keepAliveEvery(QUIET_KEEP_ALIVE_MS);
  await round('traced settled', { read, before: still });
  await round('plain settled', { before: still });
  await read.stop();
  stop.abort();
  await reader.reading;
  return plain;
}

export async function liveBudgets(page, { base, homeId, model, counted, openReal }) {
  const api = apiOf(base);
  const at = centreOf(model);
  const marker = async (what) => {
    const from = performance.now();
    const shared = await share(api, homeId, at);
    await until(page, what, `${roster(shared.entityId, true)} !== null`, undefined, {
      timeout: TIMEOUT.REACTS,
    });
    await reacted(page);
    return { shared, ms: performance.now() - from };
  };
  const first = await marker('the first marker drawn');
  await first.shared.stop();
  await until(
    page,
    'the first marker gone',
    `${roster(first.shared.entityId)} === null`,
    undefined,
    { timeout: EXPIRED_MS },
  );
  await settled(page);
  const before = await page.evaluate(readTally);
  const again = await marker('a marker drawn again');
  const after = await page.evaluate(readTally);
  counted(
    'desktop',
    'programs linked by a live marker that comes back',
    after.links - before.links,
  );
  for (const name of after.linked.slice(before.linked.length)) console.log(`      linked: ${name}`);
  const reached = await diagnose(page, { base, homeId, at, shared: again.shared, clock: 'frozen' });
  await again.shared.stop();
  timed('on a desktop: from sharing to a drawn marker', [first.ms, again.ms]);
  timed('on a desktop: from a written pose to the roster', reached);
  const real = await openReal();
  await settled(real.page, { tier: 'fast' });
  const shared = await share(api, homeId, at);
  await until(real.page, 'a marker drawn', `${roster(shared.entityId, true)} !== null`, undefined, {
    timeout: TIMEOUT.REACTS,
  });
  await diagnose(real.page, { base, homeId, at, shared, clock: 'real frames' });
  await shared.stop();
  await real.context.close();
}
