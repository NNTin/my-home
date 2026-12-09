import { once } from 'node:events';
import { siteBase } from './site-base.mjs';

const { SITE_TOKEN: token = '' } = process.env;
const base = siteBase();
const auth = { authorization: `Bearer ${token}` };
const WRITES = 5;
const WITHIN_MS = 500;
const EXPIRED_WITHIN_MS = 6000;
const STREAM_MS = 10_000;

const failures = [];
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok   ' : 'FAIL '} ${name}${detail === '' ? '' : `: ${detail}`}`);
  if (!ok) failures.push(name);
};
const redact = (text) => (token.length >= 8 ? String(text).split(token).join('[redacted]') : text);

async function api(method, path, body, headers = {}) {
  const response = await fetch(`${base}${path}`, {
    method,
    redirect: 'manual',
    headers: { ...auth, ...headers, ...(body && { 'content-type': 'application/json' }) },
    ...(body && { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  if (response.status >= 300)
    throw new Error(`${method} ${path}: HTTP ${response.status} ${redact(text).slice(0, 200)}`);
  return text ? JSON.parse(text) : null;
}

function frames(state, chunk) {
  state.text += chunk;
  state.rest += chunk;
  for (let end = state.rest.indexOf('\n\n'); end >= 0; end = state.rest.indexOf('\n\n')) {
    const data = state.rest
      .slice(0, end)
      .split('\n')
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trimStart())
      .join('\n');
    state.rest = state.rest.slice(end + 2);
    if (data) state.messages.push({ at: performance.now(), message: JSON.parse(data) });
    state.events.dispatchEvent(new Event('message'));
  }
}

async function openStream(homeId, stop) {
  const response = await fetch(`${base}/api/homes/${homeId}/live/stream`, {
    headers: { ...auth, accept: 'text/event-stream' },
    redirect: 'manual',
    signal: stop.signal,
  });
  const state = { text: '', rest: '', messages: [], response, events: new EventTarget() };
  if (!response.ok || !response.body) return state;
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  state.reading = (async () => {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      frames(state, value);
    }
  })().catch(() => {});
  return state;
}

async function arrival(state, wanted, from) {
  const signal = AbortSignal.timeout(STREAM_MS);
  const hit = () => state.messages.find(({ at, message }) => at >= from && wanted(message));
  while (!hit() && !signal.aborted) await once(state.events, 'message', { signal }).catch(() => {});
  return hit();
}

const [home] = (await api('GET', '/api/homes')).items ?? [];
if (!home) throw new Error('the environment has no home');
const stop = new AbortController();
const stream = await openStream(home.id, stop);
check(
  'the stream answers as server-sent events',
  stream.response.status === 200 &&
    /^text\/event-stream/.test(stream.response.headers.get('content-type') ?? ''),
  `${stream.response.status} ${stream.response.headers.get('content-type')}`,
);
const snapshot = await arrival(stream, (m) => m.type === 'snapshot', 0);
check('a new viewer gets the snapshot first', stream.messages[0]?.message.type === 'snapshot');

const lease = await api('POST', `/api/homes/${home.id}/live/leases`, {
  entities: [{ category: 'person', source: 'synthetic' }],
});
const [entityId] = lease.entityIds;
const leaseUrl = `/api/homes/${home.id}/live/leases/${lease.leaseId}`;
const leaseHeader = { 'x-live-lease': lease.secret };
const delays = [];
let lastWrite = performance.now();
for (let seq = 0; seq < WRITES; seq++) {
  const x = 0.5 + seq * 0.1;
  lastWrite = performance.now();
  await api(
    'PUT',
    leaseUrl,
    { seq, poses: [{ entityId, pose: { position: { x, y: 0, z: 0 }, yaw: seq * 0.3 } }] },
    leaseHeader,
  );
  const seen = await arrival(
    stream,
    (m) => m.type === 'pose' && m.entity.entityId === entityId && m.entity.pose.position.x === x,
    lastWrite,
  );
  delays.push(seen ? Math.round(seen.at - lastWrite) : null);
}
const gone = await arrival(stream, (m) => m.type === 'gone' && m.entityId === entityId, 0);
const goneAfter = gone ? Math.round(gone.at - lastWrite) : null;
stop.abort();
await stream.reading;

check(
  `each of ${WRITES} writes reaches the viewer through the proxy on its own within ${WITHIN_MS} ms`,
  Boolean(snapshot) && delays.every((ms) => ms !== null && ms <= WITHIN_MS),
  `${delays.map((ms) => (ms === null ? 'never' : `${ms} ms`)).join(', ')} after the write was sent`,
);
check(
  `without writes the entity expires and the viewer is told within ${EXPIRED_WITHIN_MS} ms`,
  gone?.message.reason === 'expired' && goneAfter !== null && goneAfter <= EXPIRED_WITHIN_MS,
  `${goneAfter === null ? 'never' : `${goneAfter} ms`} after the last write was sent`,
);
check(
  'the viewer never receives the lease, its secret or who publishes',
  !stream.text.includes(lease.leaseId) &&
    !stream.text.includes(lease.secret) &&
    !/nntin|username|authentik/i.test(stream.text),
);
const polled = await api('GET', `/api/homes/${home.id}/live`);
check(
  'the polling snapshot answers without the expired entity',
  Array.isArray(polled?.entities) && !polled.entities.some((e) => e.entityId === entityId),
);
if (failures.length) {
  console.log(`FAILED: ${failures.length} check(s): ${failures.join('; ')}`);
  process.exit(1);
}
