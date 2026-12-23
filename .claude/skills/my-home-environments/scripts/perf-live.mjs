import { readTally } from './gl-tally.mjs';
import { apiOf, openStream } from './live-feed-check.mjs';
import { sampleLine, traceMoves } from './live-move-trace.mjs';
import { timed } from './parts.mjs';
import { TIMEOUT } from './timeouts.mjs';
import { reacted, settled, until } from './waits.mjs';

const MOVES = 5;
const KEEP_ALIVE_MS = 1000;
const QUIET_KEEP_ALIVE_MS = 2500;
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
      if (keepAliveMs === QUIET_KEEP_ALIVE_MS) arm();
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
  let ticking = setInterval(() => write().catch(() => {}), KEEP_ALIVE_MS);
  return {
    entityId,
    move: (to) => {
      x = to;
      return write();
    },
    quiet: () => {
      clearInterval(ticking);
      ticking = undefined;
      keepAliveMs = QUIET_KEEP_ALIVE_MS;
      arm();
    },
    stop: async () => {
      stopped = true;
      clearInterval(ticking);
      clearTimeout(alive);
      await chain.catch(() => {});
    },
  };
}

const roster = (entityId, shown) =>
  `document.querySelector('[data-testid=live-roster] li[data-entity="${entityId}"]${shown ? '[data-shown="true"]' : ''}')`;

export async function liveBudgets(page, { base, homeId, model, counted }) {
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
  const stop = new AbortController();
  const reader = await openStream(base, homeId, stop);
  const read = await traceMoves(page, again.shared.entityId, reader);
  const moves = [];
  const round = async (name, before = async () => {}) => {
    for (let move = 1; move <= MOVES; move++) {
      const x = at.x + (move % 2 ? 0.5 : -0.5);
      const asked = performance.now();
      const settledView = await before().then(
        () => Math.round(performance.now() - asked),
        () => 'never',
      );
      const from = await again.shared.move(x);
      const seen = await until(
        page,
        'the marker heading to where it was moved',
        `${roster(again.shared.entityId)}?.dataset.to?.startsWith('${x.toFixed(2)} ') === true`,
        undefined,
        { timeout: TIMEOUT.REACTS, polling: 'raf' },
      ).then(
        () => performance.now() - from,
        () => null,
      );
      moves.push({ name: `${name}, move ${move}, settled in ${settledView} ms`, from, x, seen });
    }
  };
  const still = () => settled(page, { tier: 'fast' });
  await round('back to back');
  const reached = moves.map(({ seen }) => seen);
  await still();
  await round('back to back again');
  await still();
  await round('settled, a keepalive each second', () =>
    settled(page, { tier: 'fast', timeout: TIMEOUT.REACTS }),
  );
  again.shared.quiet();
  await round('settled', still);
  await round('settled again', still);
  await still();
  for (const [index, sample] of (await read(moves)).entries())
    console.log(`      (${moves[index].name}: ${sampleLine(sample)})`);
  stop.abort();
  await reader.reading;
  await again.shared.stop();
  timed('on a desktop: from sharing to a drawn marker', [first.ms, again.ms]);
  timed('on a desktop: from a written pose to the roster', reached);
}
