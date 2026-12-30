const LEASES = /\/live\/leases$/;

const isLease = (request) =>
  request.method() === 'POST' && LEASES.test(new URL(request.url()).pathname);

export function watchLeases(target) {
  const leases = [];
  const asked = new Map();
  target.on('request', (request) => {
    if (!isLease(request)) return;
    const lease = { asked: Date.now() };
    asked.set(request, lease);
    leases.push(lease);
  });
  target.on('requestfailed', (request) => {
    const lease = asked.get(request);
    if (lease) Object.assign(lease, { at: Date.now(), status: 'failed', ids: [] });
  });
  target.on('response', async (response) => {
    const lease = asked.get(response.request());
    if (!lease) return;
    const at = Date.now();
    const body = await response.json().catch(() => undefined);
    Object.assign(lease, { at, status: response.status(), ids: body?.entityIds ?? [] });
  });
  return leases;
}

export const readLiveStates = () => {
  const root = document.documentElement;
  return {
    share: root.getAttribute('data-app-share'),
    feed: root.getAttribute('data-app-feed'),
    chunks: (root.getAttribute('data-app-chunks') ?? '').split(' ').filter(Boolean),
  };
};

export const readFullRoster = () => ({
  at: Date.now(),
  entries: [...document.querySelectorAll('[data-testid=live-roster] li')].map((li) => ({
    id: li.dataset.entity,
    quality: li.dataset.quality ?? '',
    category: li.dataset.category ?? '',
  })),
});

const counted = ({ quality, category }) => quality !== 'last-known' && category !== 'agent';

export const rosterVerdict = (samples, count, deadline) => {
  const shown = samples.find(
    ({ at, entries }) => at <= deadline && entries.filter(counted).length === count,
  );
  if (shown) return { reached: true, at: shown.at };
  if (samples.some(({ at }) => at > deadline)) return { reached: false };
  return null;
};

export const pageVerdict = (count, deadline) => `(() => {
  const counted = ${counted};
  return (${rosterVerdict})(window.__rosterSamples ?? [], ${Number(count)}, ${Number(deadline)});
})()`;

export function rosterTrace(samples, leases, from) {
  const ms = (at) => `${at - from} ms`;
  const runs = [];
  for (const { at, entries } of samples) {
    const count = entries.filter(counted).length;
    const last = runs.at(-1);
    if (last?.count === count) last.to = at;
    else runs.push({ count, from: at, to: at });
  }
  const counts = runs.map((r) => `${r.count} (${ms(r.from)}–${ms(r.to)})`).join(', ');
  const seen = new Map();
  for (const { at, entries } of samples)
    for (const entry of entries) {
      const flags = [entry.category, entry.quality].filter(Boolean).join(' ');
      const key = `${entry.id} ${flags}`;
      if (!seen.has(key)) seen.set(key, at);
    }
  const ids = [...seen].map(([key, at]) => `${key} from ${ms(at)}`).join(', ') || 'none';
  return `counted over time: ${counts || 'no sample'}; entries: ${ids}; own lease: ${leaseTrace(leases, from)}`;
}

function leaseTrace(leases, from) {
  const ms = (at) => `${at - from} ms`;
  const one = (l) =>
    l.at === undefined
      ? `asked at ${ms(l.asked)}, no answer`
      : `${l.ids.join(' ') || 'no id'} (${l.status}) at ${ms(l.at)}`;
  return leases.map(one).join(', ') || 'no lease';
}

export function peerTrace(states, leases, from) {
  const live = states
    ? `share ${states.share ?? 'none'}, feed ${states.feed ?? 'none'}, ` +
      `live-share ${states.chunks.includes('live-share') ? 'loaded' : 'not loaded'}`
    : 'unreadable';
  return `the other page: ${live}; its leases: ${leaseTrace(leases, from)}`;
}
