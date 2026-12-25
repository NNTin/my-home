import assert from 'node:assert/strict';
import { once } from 'node:events';
import { after, test } from 'node:test';
import { LIMITS, RenderProblem } from './render.mjs';
import { createRenderServer } from './server.mjs';

const VIEWER = '<!doctype html><html><head></head><body></body></html>';
const HOST = 'export function mountHost() {}';
const body = { viewer: VIEWER, host: HOST, scene: {}, shots: [{ width: 640, height: 480 }] };
const picture = { mimeType: 'image/jpeg', data: 'AAAA', width: 640, height: 480 };

const servers = [];
after(() => {
  for (const server of servers) server.close();
});

async function serving(capture, options = {}) {
  const logged = [];
  const server = createRenderServer({ capture, log: (line) => logged.push(line), ...options });
  servers.push(server);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  const post = (payload, path = '/render') =>
    fetch(`${origin}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: typeof payload === 'string' ? payload : JSON.stringify(payload),
    });
  let left = 0;
  server.on('connection', (socket) => socket.on('close', () => (left += 1)));
  const waitingFor = async (count) => {
    for (;;) {
      const { waiting } = await (await fetch(`${origin}/health`)).json();
      if (waiting === count) return;
    }
  };
  const callerLeft = async () => {
    while (left === 0) await new Promise((resolve) => setImmediate(resolve));
  };
  return { origin, post, logged, waitingFor, callerLeft };
}

test('POST /render answers the pictures of the capture, and never to be stored', async () => {
  const asked = [];
  const { post, logged } = await serving(async (request) => {
    asked.push(request);
    return [picture];
  });
  const response = await post(body);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await response.json(), { images: [picture] });
  assert.deepEqual(asked, [body]);
  assert.deepEqual(logged, []);
});

test('GET /health answers ok, and any other address or method 404', async () => {
  const { origin, post } = await serving(async () => [picture]);
  const health = await fetch(`${origin}/health`);
  assert.deepEqual(
    [health.status, await health.json()],
    [200, { status: 'ok', release: null, waiting: 0 }],
  );
  const released = await serving(async () => [picture], {
    release: '0.1.0-staging.9+51c71a2e5d00',
  });
  assert.equal(
    (await (await fetch(`${released.origin}/health`)).json()).release,
    '0.1.0-staging.9+51c71a2e5d00',
  );
  assert.equal((await fetch(`${origin}/render`)).status, 404);
  assert.equal((await post(body, '/other')).status, 404);
});

test('a request that is no JSON, incomplete or too large is refused with 400 and not logged', async () => {
  let captures = 0;
  const { post, logged } = await serving(async () => {
    captures += 1;
    return [picture];
  });
  for (const payload of ['{', { ...body, shots: [] }, { ...body, viewer: undefined }]) {
    const response = await post(payload);
    assert.equal(response.status, 400);
    assert.equal((await response.json()).kind, 'invalid');
  }
  const large = await post({ ...body, viewer: `${VIEWER}${'x'.repeat(LIMITS.bodyBytes)}` });
  assert.deepEqual([large.status, (await large.json()).message], [400, 'The request is too large']);
  assert.deepEqual([captures, logged], [0, []]);
});

test('a failed capture answers its kind: 502 for the view, 504 over time, and says no more of another error', async () => {
  const failures = [
    new RenderProblem('view', 'The view drew no scene: This viewer is outdated'),
    new RenderProblem('timeout', 'The capture took over 20 s'),
    new Error('secret detail'),
  ];
  const { post, logged } = await serving(async () => {
    throw failures.shift();
  });
  const answers = [];
  for (let n = 0; n < 3; n++) {
    const response = await post(body);
    answers.push([response.status, await response.json()]);
  }
  assert.deepEqual(answers, [
    [502, { kind: 'view', message: 'The view drew no scene: This viewer is outdated' }],
    [504, { kind: 'timeout', message: 'The capture took over 20 s' }],
    [502, { kind: 'view', message: 'The capture failed' }],
  ]);
  assert.equal(logged.length, 3);
  assert.match(logged[2], /secret detail/);
});

test(
  'a capture asked while one runs and the queue is full answers 503',
  { timeout: 10_000 },
  async () => {
    let release;
    const { post, waitingFor } = await serving(
      () => new Promise((resolve) => (release = resolve)),
      { waiting: 1 },
    );
    const first = post(body);
    await waitingFor(1);
    const second = post(body);
    await waitingFor(2);
    const third = await post(body);
    assert.deepEqual([third.status, (await third.json()).kind], [503, 'busy']);
    release([picture]);
    assert.equal((await first).status, 200);
    await waitingFor(1);
    release([picture]);
    assert.equal((await second).status, 200);
  },
);

test('a capture whose caller left while it waited is not drawn', { timeout: 10_000 }, async () => {
  let release;
  let captures = 0;
  const { post, origin, waitingFor, callerLeft } = await serving(() => {
    captures += 1;
    return new Promise((resolve) => (release = resolve));
  });
  const first = post(body);
  await waitingFor(1);
  const leaving = new AbortController();
  const second = fetch(`${origin}/render`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: leaving.signal,
  });
  await waitingFor(2);
  leaving.abort();
  await assert.rejects(second);
  await callerLeft();
  release([picture]);
  assert.equal((await first).status, 200);
  await waitingFor(0);
  assert.equal(captures, 1);
});

test('POST /warm starts the view and answers at once; a view that is starting answers 503', async () => {
  const warmed = [];
  const { post, logged } = await serving(
    async () => {
      throw new RenderProblem('starting', 'The view is still starting');
    },
    { warm: (view) => void warmed.push(view) },
  );
  const view = { viewer: body.viewer, host: body.host, scene: body.scene };
  const warm = await post(body, '/warm');
  assert.deepEqual([warm.status, await warm.json()], [202, { status: 'warming' }]);
  assert.deepEqual(warmed, [view]);
  assert.equal((await post({ ...view, viewer: 'no page' }, '/warm')).status, 400);
  const starting = await post(body);
  assert.deepEqual(
    [starting.status, await starting.json()],
    [503, { kind: 'starting', message: 'The view is still starting' }],
  );
  assert.deepEqual(logged, []);
});
