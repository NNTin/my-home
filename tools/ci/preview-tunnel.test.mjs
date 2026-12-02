import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { close, cloudflare, open, sweep, whereOf } from './preview-tunnel.mjs';

const where = { account: 'acct', zone: 'zone' };

function fake(answers = {}) {
  const calls = [];
  const fetcher = async (url, init) => {
    const path = url.replace('https://api.cloudflare.com/client/v4', '');
    const key = `${init.method} ${path}`;
    calls.push({
      key,
      body: init.body ? JSON.parse(init.body) : undefined,
      auth: init.headers.authorization,
    });
    const answer = answers[key] ?? { result: {} };
    const status = answer.status ?? 200;
    return {
      ok: status < 400,
      status,
      json: async () => ({
        success: status < 400,
        errors: answer.errors ?? [],
        result: answer.result,
      }),
    };
  };
  return { calls, call: cloudflare({ token: 'secret', fetcher }) };
}

describe('the preview’s Cloudflare tunnel', () => {
  it('opens a tunnel, routes the host to the stand-in and adds the proxied record', async () => {
    const { calls, call } = fake({
      'POST /accounts/acct/cfd_tunnel': { result: { id: 'tun-1', token: 'run-token' } },
      'POST /zones/zone/dns_records': { result: { id: 'rec-1' } },
    });
    const opened = await open(call, {
      ...where,
      host: 'pr-7-1-ci.example.org',
      service: 'http://127.0.0.1:8081',
    });
    assert.deepEqual(opened, {
      state: { tunnelId: 'tun-1', host: 'pr-7-1-ci.example.org', recordId: 'rec-1' },
      token: 'run-token',
    });
    assert.deepEqual(
      calls.map((c) => c.key),
      [
        'POST /accounts/acct/cfd_tunnel',
        'PUT /accounts/acct/cfd_tunnel/tun-1/configurations',
        'POST /zones/zone/dns_records',
      ],
    );
    assert.deepEqual(calls[0].body, {
      name: 'my-home-preview-pr-7-1-ci.example.org',
      config_src: 'cloudflare',
    });
    assert.deepEqual(calls[1].body.config.ingress, [
      { hostname: 'pr-7-1-ci.example.org', service: 'http://127.0.0.1:8081' },
      { service: 'http_status:404' },
    ]);
    assert.deepEqual(calls[2].body, {
      type: 'CNAME',
      name: 'pr-7-1-ci.example.org',
      content: 'tun-1.cfargotunnel.com',
      proxied: true,
      ttl: 1,
      comment: 'my-home preview',
    });
    assert.ok(calls.every((c) => c.auth === 'Bearer secret'));
  });

  it('leaves no tunnel behind when the record is refused, and says what Cloudflare said', async () => {
    const { calls, call } = fake({
      'POST /accounts/acct/cfd_tunnel': { result: { id: 'tun-1', token: 't' } },
      'POST /zones/zone/dns_records': {
        status: 403,
        errors: [{ code: 10000, message: 'Authentication error' }],
      },
    });
    await assert.rejects(
      open(call, { ...where, host: 'h.example.org', service: 's' }),
      /Cloudflare refused POST \/zones\/zone\/dns_records: HTTP 403 \(10000 Authentication error\)/,
    );
    assert.deepEqual(
      calls.slice(3).map((c) => c.key),
      [
        'DELETE /accounts/acct/cfd_tunnel/tun-1/connections',
        'DELETE /accounts/acct/cfd_tunnel/tun-1',
      ],
    );
  });

  it('closes the record, the connections and the tunnel, and goes on when one is gone already', async () => {
    const { calls, call } = fake({
      'DELETE /zones/zone/dns_records/rec-1': {
        status: 404,
        errors: [{ code: 81044, message: 'Record does not exist' }],
      },
    });
    const failures = await close(call, where, { tunnelId: 'tun-1', recordId: 'rec-1' });
    assert.equal(failures.length, 1);
    assert.match(failures[0], /^the DNS record: Cloudflare refused DELETE/);
    assert.deepEqual(
      calls.map((c) => c.key),
      [
        'DELETE /zones/zone/dns_records/rec-1',
        'DELETE /accounts/acct/cfd_tunnel/tun-1/connections',
        'DELETE /accounts/acct/cfd_tunnel/tun-1',
      ],
    );
  });

  it('sweeps only preview tunnels older than the limit, with their records', async () => {
    const now = Date.parse('2026-12-02T12:00:00Z');
    const { calls, call } = fake({
      'GET /accounts/acct/cfd_tunnel?is_deleted=false&per_page=100': {
        result: [
          {
            id: 'old',
            name: 'my-home-preview-pr-1-1-ci.example.org',
            created_at: '2026-12-02T10:30:00Z',
          },
          {
            id: 'young',
            name: 'my-home-preview-pr-2-1-ci.example.org',
            created_at: '2026-12-02T11:45:00Z',
          },
          { id: 'other', name: 'the-owners-own-tunnel', created_at: '2020-01-01T00:00:00Z' },
        ],
      },
      'GET /zones/zone/dns_records?type=CNAME&per_page=500': {
        result: [
          { id: 'rec-old', content: 'old.cfargotunnel.com' },
          { id: 'rec-other', content: 'other.cfargotunnel.com' },
        ],
      },
    });
    const swept = await sweep(call, { ...where, maxAgeMinutes: 60, now });
    assert.deepEqual(swept, { removed: ['my-home-preview-pr-1-1-ci.example.org'], failures: [] });
    assert.deepEqual(
      calls.filter((c) => c.key.startsWith('DELETE')).map((c) => c.key),
      [
        'DELETE /zones/zone/dns_records/rec-old',
        'DELETE /accounts/acct/cfd_tunnel/old/connections',
        'DELETE /accounts/acct/cfd_tunnel/old',
      ],
    );
  });

  it('asks for no records when nothing is stale', async () => {
    const { calls, call } = fake({
      'GET /accounts/acct/cfd_tunnel?is_deleted=false&per_page=100': { result: [] },
    });
    assert.deepEqual(await sweep(call, { ...where, maxAgeMinutes: 60 }), {
      removed: [],
      failures: [],
    });
    assert.equal(calls.length, 1);
  });

  it('finds the zone and the account of the host from the token, the longest zone that fits', async () => {
    const { calls, call } = fake({
      'GET /zones?per_page=50': {
        result: [
          { id: 'z-other', name: 'example.com', account: { id: 'a-other' } },
          { id: 'z-org', name: 'example.org', account: { id: 'a-1' } },
          { id: 'z-ci', name: 'ci.example.org', account: { id: 'a-1' } },
        ],
      },
    });
    assert.deepEqual(await whereOf(call, 'home-pr-7-1.example.org'), {
      account: 'a-1',
      zone: 'z-org',
    });
    assert.deepEqual(await whereOf(call, 'pr-7-1.ci.example.org'), {
      account: 'a-1',
      zone: 'z-ci',
    });
    assert.equal(calls.length, 2);
    const given = await whereOf(call, 'x.example.org', {
      CLOUDFLARE_ACCOUNT_ID: 'a-given',
      CLOUDFLARE_ZONE_ID: 'z-given',
    });
    assert.deepEqual(given, { account: 'a-given', zone: 'z-given' });
    assert.equal(calls.length, 2);
  });

  it('says which permission is missing when the token sees no zone for the host', async () => {
    const { call } = fake({
      'GET /zones?per_page=50': {
        result: [{ id: 'z', name: 'example.com', account: { id: 'a' } }],
      },
    });
    await assert.rejects(
      whereOf(call, 'home-pr-7-1.example.org'),
      /sees no zone for home-pr-7-1\.example\.org \(it sees: example\.com\): give it Zone → Zone → Read/,
    );
  });
});
