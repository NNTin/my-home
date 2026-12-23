import { longTasksOf, onStream } from './live-exit-trace.mjs';

const xOf = (value) => value.toFixed(2);

async function rosterOf(page, entityId) {
  const pageAt = await page.evaluate((id) => {
    const now = () => new PerformanceMark('now').startTime;
    const list = document.querySelector('[data-testid=live-roster]');
    const changes = [];
    new MutationObserver(() => {
      const to = list.querySelector(`li[data-entity="${id}"]`)?.dataset.to;
      if (to !== undefined && to !== changes.at(-1)?.to) changes.push({ to, at: now() });
    }).observe(list, { subtree: true, attributes: true, attributeFilter: ['data-to'] });
    window.__liveRosterChanges = changes;
    return now();
  }, entityId);
  const nodeAt = performance.now();
  return async () =>
    (await page.evaluate(() => window.__liveRosterChanges)).map(({ to, at }) => ({
      x: to.split(' ')[0],
      at: nodeAt + at - pageAt,
    }));
}

export function sampleOf({ from, x, seen }, { stream, wire, roster, tasks }) {
  const after = (entries) => {
    const entry = entries.find((one) => one.x === xOf(x) && one.at >= from);
    return entry ? entry.at - from : null;
  };
  const until = seen === null ? Infinity : from + seen;
  const during = tasks.filter(({ at, ms }) => at < until && at + ms > from);
  return {
    seen,
    wire: after(wire),
    stream: after(stream),
    roster: after(roster),
    task: Math.max(0, ...during.map(({ ms }) => ms)),
  };
}

const said = (ms) => (ms === null ? 'never' : `${Math.round(ms)} ms`);

export const sampleLine = ({ seen, wire, stream, roster, task }) =>
  `roster seen after ${said(seen)}; a reader without a page had the pose after ${said(wire)}, the page's stream had the pose after ${said(stream)}, its roster changed after ${said(roster)}, its longest task ${said(task)}`;

export async function traceMoves(page, entityId, reader) {
  const stream = [];
  const detach = await onStream(page, ({ type, entity }) => {
    if (type === 'pose' && entity.entityId === entityId)
      stream.push({ x: xOf(entity.pose.position.x), at: performance.now() });
  });
  const roster = await rosterOf(page, entityId);
  const busy = await longTasksOf(page);
  const samples = async (moves) => {
    const wire = reader.messages
      .filter(({ message }) => message.type === 'pose' && message.entity.entityId === entityId)
      .map(({ at, message }) => ({ at, x: xOf(message.entity.pose.position.x) }));
    const read = { stream, wire, roster: await roster(), tasks: await busy.read({ from: 0 }) };
    return moves.map((move) => sampleOf(move, read));
  };
  return Object.assign(samples, { stop: detach });
}
