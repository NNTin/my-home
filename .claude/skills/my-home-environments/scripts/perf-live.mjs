import { readTally } from './gl-tally.mjs';
import { longTasksOf, onStream } from './live-exit-trace.mjs';
import { apiOf, openStream } from './live-feed-check.mjs';
import { sampleLine, traceMoves } from './live-move-trace.mjs';
import { timed } from './parts.mjs';
import { TIMEOUT } from './timeouts.mjs';
import { reacted, settled, until } from './waits.mjs';

const MOVES = 5;
const KEEP_ALIVE_MS = 1000;
const EXPIRED_MS = 15_000;
const GONE_POLL_MS = 100;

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
  let last;
  const write = (poses) => {
    let sent = 0;
    const done = chain.then(async () => {
      sent = performance.now();
      await api('PUT', url, { seq: seq++, poses }, headers);
      last = { sent, answered: performance.now() };
    });
    chain = done.catch(() => {});
    return done.then(() => sent);
  };
  const move = (x) => write([{ entityId, pose: { position: { x, y: 0, z: at.z }, yaw: 0 } }]);
  await move(at.x);
  const alive = setInterval(() => write([]).catch(() => {}), KEEP_ALIVE_MS);
  return {
    entityId,
    expiryMs: lease.expiryMs,
    lastWrite: () => last,
    move,
    stop: async () => {
      clearInterval(alive);
      await chain;
    },
  };
}

const ago = (ms) => (ms === undefined ? 'never' : `${Math.round(ms)} ms`);

function busiest(tasks) {
  if (!Array.isArray(tasks)) return `B's long tasks unread: ${tasks}`;
  if (!tasks.length) return 'B had no long task during the wait';
  const top = tasks.reduce((most, task) => (task.ms > most.ms ? task : most));
  const when = top.at < 0 ? `${-top.at} ms before` : `${top.at} ms after`;
  const count = `${tasks.length} long task${tasks.length === 1 ? '' : 's'}`;
  return `B's longest task ${top.ms} ms, ${when} the stop (${count})`;
}

export function goneLine({ entityId, waited, roster, tasks, gone, entities, lastWrite, expiryMs }) {
  const li = roster.li
    ? `still lists it (quality ${roster.li.quality || 'none'}, shown ${roster.li.shown || 'no'})`
    : 'no longer lists it';
  const heard = gone
    ? `B's stream said gone (${gone.reason}) ${ago(gone.at)} after the stop`
    : `B's stream carried no gone for it`;
  const held = Array.isArray(entities)
    ? `the api holds ${entities.some((entity) => entity.entityId === entityId) ? 'it' : 'not it'} among ${
        entities
          .map(
            (entity) =>
              `${entity.entityId} (${entity.category}, pose written ${ago(entity.age)} before the stop)`,
          )
          .join(', ') || 'no entity'
      }`
    : `the api's live entities unread: ${entities}`;
  const write = lastWrite
    ? `the check's last write was sent ${ago(-lastWrite.sent)} and answered ${ago(-lastWrite.answered)} before the stop, so the lease expires about ${ago(lastWrite.answered + expiryMs)} after it`
    : `the check made no write`;
  return `the first marker gone, after ${ago(waited)}: B's roster ${li}, data-received ${roster.received ?? 'none'}; ${busiest(tasks)}; ${heard}; ${held}; ${write}`;
}

async function goneTrace(page, { api, homeId, shared }) {
  const heard = [];
  const detach = await onStream(page, (message) => {
    if (message.type === 'gone' && message.entityId === shared.entityId)
      heard.push({ reason: message.reason, at: performance.now() });
  });
  const busy = await longTasksOf(page);
  await shared.stop();
  const stopped = performance.now();
  const wall = Date.now();
  return {
    stop: detach,
    line: async () => {
      const roster = await page.evaluate(`(() => {
        const list = document.querySelector('[data-testid=live-roster]');
        const li = list?.querySelector('li[data-entity="${shared.entityId}"]');
        return { received: list?.dataset.received ?? null, li: li ? { quality: li.dataset.quality, shown: li.dataset.shown } : null };
      })()`);
      const entities = await api('GET', `/api/homes/${homeId}/live`).then(
        ({ entities: list }) =>
          list.map(({ entityId, category, updatedAt }) => ({
            entityId,
            category,
            age: wall - Date.parse(updatedAt),
          })),
        (error) => error.message,
      );
      const tasks = await busy.read({ from: stopped }).catch((error) => error.message);
      const last = shared.lastWrite();
      return goneLine({
        entityId: shared.entityId,
        waited: performance.now() - stopped,
        roster,
        tasks,
        gone: heard[0] && { ...heard[0], at: heard[0].at - stopped },
        entities,
        lastWrite: last && { sent: last.sent - stopped, answered: last.answered - stopped },
        expiryMs: shared.expiryMs,
      });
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

export const goneWait = (page, entityId) =>
  until(page, 'the first marker gone', `${roster(entityId)} === null`, undefined, {
    timeout: EXPIRED_MS,
    polling: GONE_POLL_MS,
  });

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
  const leaving = await goneTrace(page, { api, homeId, shared: first.shared });
  try {
    await goneWait(page, first.shared.entityId);
  } catch (error) {
    console.log(`      (${await leaving.line()})`);
    throw error;
  } finally {
    await leaving.stop();
  }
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
