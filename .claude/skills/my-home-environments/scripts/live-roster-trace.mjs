const LEASES = /\/live\/leases$/;

export function watchOwnLeases(page) {
  const leases = [];
  page.on('response', async (response) => {
    const request = response.request();
    if (request.method() !== 'POST' || !LEASES.test(new URL(response.url()).pathname)) return;
    const at = Date.now();
    const body = await response.json().catch(() => undefined);
    leases.push({ at, status: response.status(), ids: body?.entityIds ?? [] });
  });
  return leases;
}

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
  const own =
    leases.map((l) => `${l.ids.join(' ') || 'no id'} (${l.status}) at ${ms(l.at)}`).join(', ') ||
    'no lease';
  return `counted over time: ${counts || 'no sample'}; entries: ${ids}; own lease: ${own}`;
}
