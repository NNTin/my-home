import { TIMEOUT } from './timeouts.mjs';
import { until } from './waits.mjs';

const LIVE_API = /\/api\/homes\/[^/]+\/live(\/|$)/;
const POLL_MS = 100;

const since = (clock) => Math.round(performance.now() - clock.from);

function requestsOf(page, from) {
  const seen = new Map();
  const lines = [];
  const path = (request) => new URL(request.url()).pathname.replace(/^\/api\/homes\/[^/]+/, '');
  const sent = (request) => {
    if (from.from === undefined) return;
    if (!LIVE_API.test(new URL(request.url()).pathname)) return;
    if (request.method() === 'GET' && path(request) === '/live/stream') return;
    seen.set(request, { method: request.method(), path: path(request), sent: since(from) });
  };
  const ended = async (request, failure) => {
    const entry = seen.get(request);
    if (!entry) return;
    seen.delete(request);
    const response = failure ? null : await request.response().catch(() => null);
    const answer = failure ?? `${response?.status() ?? 'no answer'}`;
    lines.push(
      `${entry.method} ${entry.path} sent ${entry.sent} ms, ended ${since(from)} ms: ${answer}`,
    );
  };
  const finished = (request) => void ended(request);
  const failed = (request) => void ended(request, `failed ${request.failure()?.errorText}`);
  page.on('request', sent);
  page.on('requestfinished', finished);
  page.on('requestfailed', failed);
  return () => {
    page.off('request', sent);
    page.off('requestfinished', finished);
    page.off('requestfailed', failed);
    for (const entry of seen.values())
      lines.push(`${entry.method} ${entry.path} sent ${entry.sent} ms: still open`);
    return lines;
  };
}

async function streamOf(page, from) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Network.enable');
  const lines = [];
  const posed = new Set();
  cdp.on('Network.eventSourceMessageReceived', ({ data }) => {
    let message;
    try {
      message = JSON.parse(data);
    } catch {
      return;
    }
    if (from.from === undefined) return;
    const at = since(from);
    if (message.type === 'pose') {
      const id = message.entity?.entityId;
      if (posed.has(id)) return;
      posed.add(id);
      lines.push(`pose of ${id} at ${at} ms (first after the click)`);
    } else if (message.type === 'gone') {
      lines.push(`gone ${message.entityId} (${message.reason}) at ${at} ms`);
    } else if (message.type === 'snapshot') {
      const ids = (message.entities ?? []).map((entity) => entity.entityId).join(', ');
      lines.push(`snapshot [${ids}] at ${at} ms`);
    }
  });
  return async () => {
    await cdp.detach().catch(() => {});
    return lines;
  };
}

async function heldOf(page, homeId) {
  const startedAt = performance.now();
  await page.evaluate(
    ({ path, ms }) => {
      const t0 = performance.now();
      const trace = { lines: [], last: undefined };
      const poll = () =>
        fetch(path, { cache: 'no-store' })
          .then(async (response) =>
            response.ok
              ? (await response.json()).entities.map((entity) => entity.entityId).join(', ')
              : `HTTP ${response.status}`,
          )
          .catch((error) => `failed ${error.message}`)
          .then((ids) => {
            if (ids !== trace.last) trace.lines.push({ ids, at: performance.now() - t0 });
            trace.last = ids;
          });
      trace.timer = setInterval(() => void poll(), ms);
      window.__liveExitTrace = trace;
    },
    { path: `/api/homes/${encodeURIComponent(homeId)}/live`, ms: POLL_MS },
  );
  return {
    released: (entityId) =>
      until(
        page,
        `the api to hold no entity ${entityId}`,
        (id) => {
          const last = window.__liveExitTrace?.last;
          return last !== undefined && !last.split(', ').includes(id);
        },
        entityId,
        { timeout: TIMEOUT.REACTS, polling: POLL_MS },
      ).catch(() => {}),
    stop: async (from) => {
      const lines = await page.evaluate(() => {
        const trace = window.__liveExitTrace;
        clearInterval(trace.timer);
        return trace.lines;
      });
      return lines.map(({ ids, at }) => `[${ids}] at ${Math.round(startedAt + at - from.from)} ms`);
    },
  };
}

export async function traceExit({ walker, watcher, homeId }) {
  const clock = { from: undefined };
  const requests = requestsOf(walker, clock);
  const stream = await streamOf(watcher, clock);
  const held = await heldOf(watcher, homeId);
  return {
    begin: () => (clock.from = performance.now()),
    end: async (entityId) => {
      await held.released(entityId);
      const [frames, entities] = await Promise.all([stream(), held.stop(clock)]);
      const report = [
        ...requests().map((line) => `A's request ${line}`),
        ...frames.map((line) => `B's stream ${line}`),
        ...entities
          .filter((line) => !line.includes(' at -'))
          .map((line) => `the api's live entities ${line}`),
      ];
      for (const line of report) console.log(`      (leaving Walk: ${line})`);
      return frames.filter((line) => line.startsWith(`gone ${entityId} `));
    },
  };
}
