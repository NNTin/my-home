import { readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseEnvironment } from '../environment';
import { BOT, clientDeps, fakeFetch, NOW, type Route, siteToken } from '../testing';
import { blamesEnvironment, isLoginRedirect, SiteClient } from './site';

const staging = parseEnvironment('staging', ['staging']);
const SSO = { status: 302, location: 'https://auth.nntin.xyz/application/o/authorize/?x=1' };

function routes(table: Record<string, Route>): Route {
  return (url, init) => {
    for (const [prefix, route] of Object.entries(table)) {
      if (url.startsWith(prefix)) return route(url, init);
    }
    throw new Error(`unexpected request ${url}`);
  };
}

describe('the site token', () => {
  it('is exchanged once, cached privately, and reused', async () => {
    const fake = fakeFetch(
      routes({
        'https://api.github.com/user': () => BOT,
        'https://home-staging.nntin.xyz/agent-auth/token': () => siteToken('tok-a'),
      }),
    );
    const deps = clientDeps(fake.fetch);
    const token = await new SiteClient(staging, deps).token();
    expect(token).toEqual({ kind: 'token', token: 'tok-a', expiresAt: NOW / 1000 + 3600 });
    const file = path.join(deps.settings.cacheDir, 'home-staging.nntin.xyz.json');
    expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(statSync(deps.settings.cacheDir).mode & 0o777).toBe(0o700);
    expect(JSON.parse(readFileSync(file, 'utf8'))).toMatchObject({ access_token: 'tok-a' });

    const again = await new SiteClient(staging, deps).token();
    expect(again).toMatchObject({ token: 'tok-a' });
    expect(fake.calls.filter((call) => call.url.endsWith('/agent-auth/token'))).toHaveLength(1);
  });

  it('is exchanged again when the cached one is within the refresh window', async () => {
    const fake = fakeFetch(
      routes({
        'https://api.github.com/user': () => BOT,
        'https://home-staging.nntin.xyz/agent-auth/token': () => siteToken('tok-new'),
      }),
    );
    const deps = clientDeps(fake.fetch);
    writeFileSync(
      path.join(deps.settings.cacheDir, 'home-staging.nntin.xyz.json'),
      JSON.stringify({ access_token: 'tok-old', expires_at: NOW / 1000 + 200 }),
    );
    expect(await new SiteClient(staging, deps).token()).toMatchObject({ token: 'tok-new' });
  });

  it('is refused without a GitHub token, before any request', async () => {
    const fake = fakeFetch(() => {
      throw new Error('no request expected');
    });
    const result = await new SiteClient(
      staging,
      clientDeps(fake.fetch, { githubToken: async () => null }),
    ).token();
    expect(result).toMatchObject({ kind: 'refused', message: expect.stringMatching(/GH_TOKEN/) });
  });

  it("is refused for another account's GitHub token", async () => {
    const fake = fakeFetch(
      routes({
        'https://api.github.com/user': () => ({ status: 200, body: { login: 'someone' } }),
      }),
    );
    const result = await new SiteClient(staging, clientDeps(fake.fetch)).token();
    expect(result).toMatchObject({ kind: 'refused', message: expect.stringMatching(/'someone'/) });
  });

  it('is unavailable, not the environment, when GitHub cannot be asked', async () => {
    const fake = fakeFetch(routes({ 'https://api.github.com/user': () => 'network-error' }));
    const result = await new SiteClient(staging, clientDeps(fake.fetch)).token();
    expect(result.kind).toBe('unavailable');
    expect(blamesEnvironment(result as never)).toBe(false);
  });

  it.each([
    [401, { error: 'invalid_token' }, 'refused'],
    [401, { error: 'missing_token' }, 'refused'],
    [400, { error: 'wrong_host' }, 'refused'],
    [429, { error: 'rate_limited', retry_after_seconds: 600 }, 'unavailable'],
    [502, { error: 'bad_gateway' }, 'unreachable'],
    [503, 'oops', 'unreachable'],
    [200, { nope: 1 }, 'unreachable'],
  ] as const)('an exchange answering %i %j is %s', async (status, body, kind) => {
    const fake = fakeFetch(
      routes({
        'https://api.github.com/user': () => BOT,
        'https://home-staging.nntin.xyz/agent-auth/token': () => ({ status, body }),
      }),
    );
    expect((await new SiteClient(staging, clientDeps(fake.fetch)).token()).kind).toBe(kind);
  });

  it('waits once as a 429 asks, then retries', async () => {
    let calls = 0;
    const fake = fakeFetch(
      routes({
        'https://api.github.com/user': () => BOT,
        'https://home-staging.nntin.xyz/agent-auth/token': () =>
          ++calls === 1
            ? { status: 429, body: { error: 'rate_limited', retry_after_seconds: 5 } }
            : siteToken('tok-after'),
      }),
    );
    const deps = clientDeps(fake.fetch);
    expect(await new SiteClient(staging, deps).token()).toMatchObject({ token: 'tok-after' });
    expect(deps.slept).toEqual([5000]);
  });
});

describe('an authenticated request', () => {
  it('exchanges again and retries once after a redirect to SSO', async () => {
    let tokens = 0;
    const fake = fakeFetch(
      routes({
        'https://api.github.com/user': () => BOT,
        'https://home-staging.nntin.xyz/agent-auth/token': () => siteToken(`tok-${++tokens}`),
        'https://home-staging.nntin.xyz/api/homes': (_url, init) =>
          new Headers(init?.headers).get('authorization') === 'Bearer tok-2'
            ? { status: 200, body: { items: [] } }
            : SSO,
      }),
    );
    const result = await new SiteClient(staging, clientDeps(fake.fetch)).get('/api/homes');
    expect(result).toMatchObject({ kind: 'response', status: 200 });
    expect(tokens).toBe(2);
  });

  it('is an SSO failure when a fresh token still redirects to SSO', async () => {
    const fake = fakeFetch(
      routes({
        'https://api.github.com/user': () => BOT,
        'https://home-staging.nntin.xyz/agent-auth/token': () => siteToken(),
        'https://home-staging.nntin.xyz/api/health': () => SSO,
      }),
    );
    const result = await new SiteClient(staging, clientDeps(fake.fetch)).get('/api/health');
    expect(result).toMatchObject({ kind: 'sso' });
    expect(blamesEnvironment(result as never)).toBe(true);
  });

  it('returns a refused token as a result instead of exiting', async () => {
    const fake = fakeFetch(
      routes({
        'https://api.github.com/user': () => ({ status: 401 }),
      }),
    );
    const result = await new SiteClient(staging, clientDeps(fake.fetch)).get('/api/health');
    expect(result).toMatchObject({ kind: 'refused' });
  });

  it('is unreachable on a network error', async () => {
    const fake = fakeFetch(
      routes({
        'https://api.github.com/user': () => BOT,
        'https://home-staging.nntin.xyz/agent-auth/token': () => siteToken(),
        'https://home-staging.nntin.xyz/': () => 'network-error',
      }),
    );
    const result = await new SiteClient(staging, clientDeps(fake.fetch)).get('/');
    expect(result).toMatchObject({ kind: 'unreachable' });
  });
});

describe('isLoginRedirect', () => {
  it.each([
    [302, 'https://auth.nntin.xyz/x', true],
    [307, 'https://auth.nntin.xyz/', true],
    [308, 'https://auth.nntin.xyz/', false],
    [302, 'https://home.nntin.xyz/', false],
    [200, 'https://auth.nntin.xyz/', false],
    [302, null, false],
  ] as const)('%i to %s is %s', (status, location, want) => {
    expect(isLoginRedirect(status, location)).toBe(want);
  });
});
