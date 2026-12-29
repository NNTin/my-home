import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import { CLOUDFLARED_KEEP_ALIVE_MS, createEdge } from './edge-stand-in.mjs';

const listen = (server) =>
  new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));

describe('the edge stand-in', () => {
  const seen = [];
  let clock = 1_000_000;
  let app;
  let edge;
  let base;

  before(async () => {
    app = http.createServer((request, response) => {
      const chunks = [];
      request.on('data', (chunk) => chunks.push(chunk));
      request.on('end', () => {
        seen.push({
          method: request.method,
          url: request.url,
          headers: request.headers,
          body: Buffer.concat(chunks).toString(),
        });
        response.writeHead(request.url === '/api/mcp' ? 401 : 200, {
          'content-type': 'text/plain',
          'x-from': 'app',
        });
        response.end(`app ${request.url}`);
      });
    });
    const appPort = await listen(app);
    edge = createEdge({
      upstream: `http://127.0.0.1:${appPort}`,
      logins: ['nntin-bot'],
      signOn: 'https://auth.example/',
      tokenSeconds: 60,
      loginOf: async (token) => {
        if (token === 'github-down') throw new Error('unreachable');
        return { 'bot-token': 'nntin-bot', 'other-token': 'someone-else' }[token];
      },
      now: () => clock,
    });
    base = `http://127.0.0.1:${await listen(edge)}`;
  });
  after(() => {
    edge.close();
    app.close();
  });

  const ask = (path, init = {}) => fetch(`${base}${path}`, { redirect: 'manual', ...init });
  const exchange = (token) =>
    ask('/agent-auth/token', {
      method: 'POST',
      headers: token ? { authorization: `Bearer ${token}` } : {},
    });
  const siteToken = async () => (await (await exchange('bot-token')).json()).access_token;

  it('keeps an idle connection open longer than cloudflared does, so cloudflared never reuses one it closed', () => {
    assert.ok(edge.keepAliveTimeout > CLOUDFLARED_KEEP_ALIVE_MS);
    assert.ok(edge.headersTimeout > edge.keepAliveTimeout);
  });

  it('redirects a request without a sign-in to the sign-on, and the app never sees it', async () => {
    seen.length = 0;
    for (const [path, method] of [
      ['/', 'GET'],
      ['/api/homes', 'GET'],
      ['/api/whoami', 'HEAD'],
      ['/api/access/keys', 'POST'],
      ['/commit.txt', 'GET'],
    ]) {
      const answer = await ask(path, { method });
      assert.equal(answer.status, 302, path);
      assert.equal(answer.headers.get('location'), 'https://auth.example/');
      assert.equal(answer.headers.get('set-cookie'), null);
    }
    assert.deepEqual(seen, []);
  });

  it('lets the public paths through untouched, for every method', async () => {
    seen.length = 0;
    const live = await ask('/api/health/live');
    assert.equal(live.status, 200);
    assert.equal(live.headers.get('x-from'), 'app');
    const mcp = await ask('/api/mcp', {
      method: 'POST',
      headers: { authorization: 'Bearer mcp-key', 'content-type': 'application/json' },
      body: '{"jsonrpc":"2.0"}',
    });
    assert.equal(mcp.status, 401);
    for (const path of [
      '/.well-known/oauth-protected-resource',
      '/.well-known/oauth-protected-resource/api/mcp',
      '/.well-known/oauth-authorization-server',
      '/api/oauth/register',
      '/api/oauth/token',
    ]) {
      assert.equal((await ask(path, { method: 'POST' })).status, 200, path);
    }
    assert.equal((await ask('/api/mcp', { method: 'DELETE' })).status, 401);
    const posted = seen.find((request) => request.url === '/api/mcp' && request.method === 'POST');
    assert.equal(posted.headers.authorization, 'Bearer mcp-key');
    assert.equal(posted.body, '{"jsonrpc":"2.0"}');
    assert.equal(posted.headers['x-authentik-username'], undefined);
  });

  it('keeps the paths of a signed-in person behind the sign-on', async () => {
    for (const path of ['/api/oauth/authorize', '/api/oauth/requests/1', '/api/oauth/consent']) {
      assert.equal((await ask(path)).status, 302, path);
    }
    assert.equal((await ask('/api/access/grants')).status, 302);
    assert.equal((await ask('/api/healthz/live')).status, 302);
    assert.equal((await ask('/api/health')).status, 302);
  });

  it('exchanges an agent account’s GitHub token for a site token, and nobody else’s', async () => {
    assert.deepEqual(
      [(await exchange()).status, await (await exchange()).json()],
      [401, { error: 'missing_token' }],
    );
    const stranger = await exchange('other-token');
    assert.deepEqual([stranger.status, await stranger.json()], [401, { error: 'invalid_token' }]);
    assert.equal((await exchange('no-such-token')).status, 401);
    assert.equal((await exchange('github-down')).status, 502);
    assert.equal((await ask('/agent-auth/token')).status, 405);
    const answer = await exchange('bot-token');
    const body = await answer.json();
    assert.equal(answer.status, 200);
    assert.equal(body.expires_in, 60);
    assert.equal(body.host, new URL(base).host);
    assert.match(body.access_token, /^[\w-]{40,}$/);
  });

  it('sends a signed-in request on as the account, without the token and without a forged identity', async () => {
    const token = await siteToken();
    seen.length = 0;
    const answer = await ask('/api/homes/home/seed', {
      method: 'PUT',
      headers: {
        authorization: `Bearer ${token}`,
        'x-authentik-username': 'owner',
        'x-authentik-groups': 'admins',
        'x-my-home-actor': 'agent',
        'content-type': 'application/json',
      },
      body: '{"a":1}',
    });
    assert.equal(answer.status, 200);
    assert.equal(await answer.text(), 'app /api/homes/home/seed');
    assert.equal(seen.length, 1);
    const [request] = seen;
    assert.equal(request.method, 'PUT');
    assert.equal(request.body, '{"a":1}');
    assert.equal(request.headers.authorization, undefined);
    assert.equal(request.headers['x-authentik-username'], 'nntin-bot');
    assert.equal(request.headers['x-authentik-groups'], 'authentik Admins|ao-users');
    assert.equal(request.headers['x-my-home-actor'], 'agent');
    assert.equal(request.headers['x-forwarded-proto'], 'https');
  });

  it('does not let a forged identity through on a public path either', async () => {
    seen.length = 0;
    await ask('/api/health/live', { headers: { 'x-authentik-username': 'owner' } });
    assert.equal(seen[0].headers['x-authentik-username'], undefined);
  });

  it('refuses a token it did not give, and one that expired', async () => {
    assert.equal((await ask('/', { headers: { authorization: 'Bearer made-up' } })).status, 302);
    const token = await siteToken();
    const signed = { headers: { authorization: `Bearer ${token}` } };
    assert.equal((await ask('/', signed)).status, 200);
    clock += 61_000;
    assert.equal((await ask('/', signed)).status, 302);
  });

  it('answers 502 when the app is not there', async () => {
    const lonely = createEdge({ upstream: 'http://127.0.0.1:9', loginOf: async () => 'nntin-bot' });
    const port = await listen(lonely);
    const answer = await fetch(`http://127.0.0.1:${port}/api/health/live`);
    assert.equal(answer.status, 502);
    lonely.close();
  });
});

describe('the edge stand-in, watching the app', () => {
  it('logs a request that took 5 s or more by its path, never its query, and stays quiet otherwise', async () => {
    let clock = 0;
    const lines = [];
    const app = http.createServer((request, response) => {
      if (request.url?.includes('slow')) clock += 6000;
      response.end('ok');
    });
    const edge = createEdge({
      upstream: `http://127.0.0.1:${await listen(app)}`,
      now: () => clock,
      log: (line) => lines.push(line),
    });
    const base = `http://127.0.0.1:${await listen(edge)}`;
    try {
      await (await fetch(`${base}/api/health/live`)).text();
      await (await fetch(`${base}/api/mcp?slow=1&token=secret`)).text();
      await new Promise((resolve) => setTimeout(resolve, 50));
      assert.equal(lines.length, 1);
      assert.match(lines[0] ?? '', / slow GET \/api\/mcp 200 after 6000 ms$/);
      assert.doesNotMatch(lines[0] ?? '', /secret/);
    } finally {
      edge.close();
      app.close();
    }
  });

  it("records every request as it arrives and as it closes, by Cloudflare's ray and its path only", async () => {
    let clock = 100;
    const records = [];
    const app = http.createServer((request, response) => {
      clock += 7;
      response.end('ok');
    });
    const edge = createEdge({
      upstream: `http://127.0.0.1:${await listen(app)}`,
      now: () => clock,
      log: () => {},
      arrive: (record) => records.push(record),
    });
    const base = `http://127.0.0.1:${await listen(edge)}`;
    try {
      await (
        await fetch(`${base}/api/health/live?token=secret`, { headers: { 'cf-ray': 'ray-1-DFW' } })
      ).text();
      await new Promise((resolve) => setImmediate(resolve));
      assert.deepEqual(records, [
        { at: 100, event: 'arrived', ray: 'ray-1-DFW', method: 'GET', path: '/api/health/live' },
        {
          at: 107,
          event: 'closed',
          ray: 'ray-1-DFW',
          method: 'GET',
          path: '/api/health/live',
          status: 200,
          ms: 7,
          abandoned: false,
        },
      ]);
      assert.doesNotMatch(JSON.stringify(records), /secret/);
    } finally {
      edge.close();
      app.close();
    }
  });
});
