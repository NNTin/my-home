import { TIMEOUT } from './timeouts.mjs';
import { settled, until } from './waits.mjs';

const LIVE_API = /\/api\/homes\/[^/]+\/live(\/|$)/;
const POLL_MS = 100;
const QUIET_MS = 1000;
const BEFORE_MS = 2000;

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

export async function onStream(page, take) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Network.enable');
  cdp.on('Network.eventSourceMessageReceived', ({ data }) => {
    let message;
    try {
      message = JSON.parse(data);
    } catch {
      return;
    }
    take(message);
  });
  return () => cdp.detach().catch(() => {});
}

async function streamOf(page, from) {
  const lines = [];
  const gone = [];
  const posed = new Set();
  const detach = await onStream(page, (message) => {
    if (from.from === undefined) return;
    const at = since(from);
    if (message.type === 'pose') {
      const id = message.entity?.entityId;
      if (posed.has(id)) return;
      posed.add(id);
      lines.push(`pose of ${id} at ${at} ms (first after the click)`);
    } else if (message.type === 'gone') {
      gone.push({ entityId: message.entityId, reason: message.reason, at });
      lines.push(`gone ${message.entityId} (${message.reason}) at ${at} ms`);
    } else if (message.type === 'snapshot') {
      const ids = (message.entities ?? []).map((entity) => entity.entityId).join(', ');
      lines.push(`snapshot [${ids}] at ${at} ms`);
    }
  });
  return async () => {
    await detach();
    return { lines, gone };
  };
}

export async function longTasksOf(page) {
  const pageAt = await page.evaluate(() => {
    const trace = { tasks: [] };
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries())
        trace.tasks.push({ start: entry.startTime, ms: entry.duration });
    }).observe({ type: 'longtask', buffered: true });
    window.__liveLongTasks = trace;
    return new PerformanceMark('now').startTime;
  });
  const nodeAt = performance.now();
  return {
    quiet: () =>
      until(
        page,
        `no long task for ${QUIET_MS} ms`,
        (ms) => {
          const last = window.__liveLongTasks.tasks.at(-1);
          return new PerformanceMark('now').startTime - (last ? last.start + last.ms : 0) >= ms;
        },
        QUIET_MS,
        { timeout: TIMEOUT.SETTLE, polling: POLL_MS },
      ),
    read: async (clock) => {
      const tasks = await page.evaluate(() => window.__liveLongTasks.tasks);
      return tasks
        .map(({ start, ms }) => ({ at: Math.round(nodeAt + start - pageAt - clock.from), ms }))
        .filter(({ at, ms }) => at + ms >= -BEFORE_MS)
        .map(({ at, ms }) => ({ at, ms: Math.round(ms) }));
    },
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
  const busy = await longTasksOf(watcher);
  return {
    ready: async () => {
      await settled(watcher, { tier: 'fast' });
      await busy.quiet();
    },
    begin: () => (clock.from = performance.now()),
    end: async (entityId) => {
      await held.released(entityId);
      const [frames, entities, tasks] = await Promise.all([
        stream(),
        held.stop(clock),
        busy.read(clock),
      ]);
      const report = [
        ...requests().map((line) => `A's request ${line}`),
        ...frames.lines.map((line) => `B's stream ${line}`),
        ...entities
          .filter((line) => !line.includes(' at -'))
          .map((line) => `the api's live entities ${line}`),
        ...tasks.map(({ at, ms }) => `B's long task at ${at} ms for ${ms} ms`),
      ];
      if (!tasks.length) report.push(`B had no long task from ${BEFORE_MS} ms before the click`);
      for (const line of report) console.log(`      (leaving Walk: ${line})`);
      const gone = frames.gone.find((frame) => frame.entityId === entityId);
      return { gone, busiest: Math.max(0, ...tasks.map(({ ms }) => ms)) };
    },
  };
}
