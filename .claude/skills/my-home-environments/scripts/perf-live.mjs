import { readTally } from './gl-tally.mjs';
import { apiOf, openStream } from './live-feed-check.mjs';
import { sampleLine, traceMoves } from './live-move-trace.mjs';
import { timed } from './parts.mjs';
import { TIMEOUT } from './timeouts.mjs';
import { reacted, settled, until } from './waits.mjs';

const MOVES = 5;
const KEEP_ALIVE_MS = 1000;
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

export async function share(api, homeId, at) {
  const lease = await api('POST', `/api/homes/${homeId}/live/leases`, {
    entities: [{ category: 'person', source: 'synthetic' }],
  });
  const [entityId] = lease.entityIds;
  const url = `/api/homes/${homeId}/live/leases/${lease.leaseId}`;
  const headers = { 'x-live-lease': lease.secret };
  let seq = 0;
  let chain = Promise.resolve();
  const write = (poses) => {
    let sent = 0;
    chain = chain.then(() => {
      sent = performance.now();
      return api('PUT', url, { seq: seq++, poses }, headers);
    });
    return chain.then(() => sent);
  };
  const move = (x) => write([{ entityId, pose: { position: { x, y: 0, z: at.z }, yaw: 0 } }]);
  await move(at.x);
  const alive = setInterval(() => write([]).catch(() => {}), KEEP_ALIVE_MS);
  return {
    entityId,
    move,
    stop: async () => {
      clearInterval(alive);
      await chain.catch(() => {});
    },
  };
}

export async function sampleMoves(centre, { settle, move, see }) {
  const moves = [];
  for (let index = 1; index <= MOVES; index++) {
    const asked = performance.now();
    await settle();
    const settledIn = performance.now() - asked;
    const x = centre + (index % 2 ? 0.5 : -0.5);
    const from = await move(x);
    const seen = await see(x).then(
      () => performance.now() - from,
      () => null,
    );
    moves.push({ settledIn, from, x, seen });
  }
  await settle();
  return moves;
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
  const trace = await traceMoves(page, again.shared.entityId, reader);
  const moves = await sampleMoves(at.x, {
    settle: () => settled(page, { tier: 'fast' }),
    move: again.shared.move,
    see: (x) =>
      until(
        page,
        'the marker heading to where it was moved',
        `${roster(again.shared.entityId)}?.dataset.to?.startsWith('${x.toFixed(2)} ') === true`,
        undefined,
        { timeout: TIMEOUT.REACTS, polling: 'raf' },
      ),
  });
  for (const [index, sample] of (await trace.read(moves)).entries())
    console.log(
      `      (move ${index + 1}, on a view settled after ${Math.round(moves[index].settledIn)} ms: ${sampleLine(sample)})`,
    );
  await trace.stop();
  stop.abort();
  await reader.reading;
  await again.shared.stop();
  timed('on a desktop: from sharing to a drawn marker', [first.ms, again.ms]);
  timed(
    'on a desktop: from a written pose to the roster',
    moves.map(({ seen }) => seen),
  );
}
