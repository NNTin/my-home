import Fastify from 'fastify';
import {
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import { pino } from 'pino';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { buildApp } from '../src/app';
import { loadConfig, type Config } from '../src/core/config';
import { errorHandler } from '../src/core/errors';
import {
  NO_IDENTITY,
  ROUTE_ACCESS,
  routeAccess,
  routeKey,
  type RouteRules,
} from '../src/core/route-access';
import { createDatabase } from '../src/db/client';

const OK = z.object({ ok: z.boolean() });
const ID = z.object({ id: z.string() });
const answered = { schema: { response: { 200: OK } } };
const ok = () => ({ ok: true });

const ORIGIN = 'https://home.example';
const config = (env: Config['env'], requiredGroups: string[] = []) => ({
  identityRequired: env === 'production',
  agentUsernames: ['nntin-bot'],
  publicOrigin: ORIGIN,
  requiredGroups,
});

function bare(rules: RouteRules, env: Config['env'] = 'production', requiredGroups?: string[]) {
  const app = Fastify().withTypeProvider<ZodTypeProvider>();
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  app.setErrorHandler(errorHandler);
  app.addHook('onRoute', routeAccess({ rules, config: config(env, requiredGroups) }));
  return app;
}

const owner = { 'x-authentik-username': 'owner' };
const agent = { 'x-authentik-username': 'nntin-bot' };

describe('a route the manifest does not know', () => {
  it('stops the app from starting', async () => {
    const app = bare({});
    expect(() => app.get('/api/new', answered, ok)).toThrow(
      'The route GET /api/new is not in apps/api/route-access.json',
    );
  });

  it('is found by its method and its whole URL, so another method is unknown', () => {
    const app = bare({ 'GET /api/thing': { access: 'signed-in' } });
    app.get('/api/thing', answered, ok);
    expect(() => app.delete('/api/thing', answered, ok)).toThrow('DELETE /api/thing');
  });

  it('may not be served outside /api and /.well-known', () => {
    const app = bare({ 'GET /admin': { access: 'signed-in' } });
    expect(() => app.get('/admin', answered, ok)).toThrow('outside /api and /.well-known');
  });
});

describe('the schemas a route declares', () => {
  it('needs params, body and a 2xx response schema', () => {
    const app = bare({ 'POST /api/things/:id': { access: 'signed-in' } });
    expect(() => app.post('/api/things/:id', {}, ok)).toThrow(
      /no params schema; .* no body schema .*; .* no 2xx response schema/,
    );
  });

  it('accepts a body or a response the manifest names as raw, or no body', async () => {
    const app = bare({
      'POST /api/upload': { access: 'signed-in', body: 'raw', response: 'raw' },
      'POST /api/things/:id/restore': { access: 'signed-in', body: 'none' },
    });
    app.post('/api/upload', {}, () => 'stored');
    app.post('/api/things/:id/restore', { schema: { params: ID, ...answered.schema } }, ok);
    await app.ready();
  });

  it('refuses an exception the route does not need', () => {
    const app = bare({
      'POST /api/things': { access: 'signed-in', body: 'none', response: 'raw' },
    });
    expect(() =>
      app.post('/api/things', { schema: { body: OK, response: { 201: OK } } }, ok),
    ).toThrow(/"body": "none" is wrong; .* "response": "raw" is wrong/);
  });
});

describe('who may call a route', () => {
  const rules: RouteRules = {
    'GET /api/open': { access: 'public' },
    'GET /api/probe': { access: 'probe' },
    'GET /api/token': { access: 'bearer' },
    'GET /api/mine': { access: 'signed-in' },
    'POST /api/things/:id/purge': { access: 'owner', body: 'none' },
  };
  const serve = (env: Config['env']) => {
    const app = bare(rules, env);
    for (const url of ['/api/open', '/api/probe', '/api/token', '/api/mine'])
      app.get(url, answered, ok);
    app.post('/api/things/:id/purge', { schema: { params: ID, ...answered.schema } }, ok);
    return app;
  };

  it('in production, refuses a signed-in or owner route without an identity, before the body', async () => {
    const app = serve('production');
    const mine = await app.inject({ method: 'GET', url: '/api/mine' });
    expect([mine.statusCode, mine.json<{ message: string }>().message]).toEqual([
      403,
      'This route needs a signed-in identity',
    ]);
    expect((await app.inject({ method: 'HEAD', url: '/api/mine' })).statusCode).toBe(403);
    const purge = await app.inject({
      method: 'POST',
      url: '/api/things/1/purge',
      headers: { 'x-my-home-actor': 'owner', 'content-type': 'application/json' },
      payload: '{not json',
    });
    expect(purge.statusCode).toBe(403);
    expect((await app.inject({ method: 'GET', url: '/api/mine', headers: owner })).statusCode).toBe(
      200,
    );
  });

  it('in production, makes a change only from its own origin', async () => {
    const app = serve('production');
    const url = '/api/things/1/purge';
    const post = (headers: Record<string, string>) =>
      app.inject({ method: 'POST', url, headers: { ...owner, ...headers } });
    for (const headers of [
      { 'sec-fetch-site': 'same-site' },
      { 'sec-fetch-site': 'cross-site' },
      { origin: 'https://other.example' },
      { origin: 'null' },
      { origin: ORIGIN, 'sec-fetch-site': 'same-site' },
    ]) {
      const res = await post(headers);
      expect([
        JSON.stringify(headers),
        res.statusCode,
        res.json<{ message: string }>().message,
      ]).toEqual([JSON.stringify(headers), 403, `A change is made from ${ORIGIN} only`]);
    }
    for (const headers of [
      {},
      { origin: ORIGIN, 'sec-fetch-site': 'same-origin' },
      { 'sec-fetch-site': 'none' },
    ])
      expect((await post(headers)).statusCode, JSON.stringify(headers)).toBe(200);
    const read = await app.inject({
      method: 'GET',
      url: '/api/mine',
      headers: { ...owner, 'sec-fetch-site': 'cross-site' },
    });
    expect(read.statusCode).toBe(200);
  });

  it('serves a public, probe or bearer route without an identity', async () => {
    const app = serve('production');
    for (const url of ['/api/open', '/api/probe', '/api/token'])
      expect((await app.inject({ method: 'GET', url })).statusCode, url).toBe(200);
  });

  it('refuses an agent on an owner route even if the route forgot its own check', async () => {
    const app = serve('production');
    const url = '/api/things/1/purge';
    const byAgent = await app.inject({ method: 'POST', url, headers: agent });
    expect([byAgent.statusCode, byAgent.json<{ message: string }>().message]).toEqual([
      403,
      'Only the owner may do this, not an agent',
    ]);
    expect((await app.inject({ method: 'POST', url, headers: owner })).statusCode).toBe(200);
  });

  it('outside production, lets a request without an identity through as before', async () => {
    const app = serve('test');
    expect((await app.inject({ method: 'GET', url: '/api/mine' })).statusCode).toBe(200);
    const url = '/api/things/1/purge';
    const declared = { 'x-my-home-actor': 'agent' };
    expect((await app.inject({ method: 'POST', url, headers: declared })).statusCode).toBe(403);
  });
});

describe('the groups the site admits (API_REQUIRED_GROUPS)', () => {
  const ADMITTED = ['authentik Admins', 'my-home-users'];
  const NOT_ADMITTED = 'This identity is in none of the groups this site admits';
  const rules: RouteRules = {
    'GET /api/open': { access: 'public' },
    'GET /api/probe': { access: 'probe' },
    'GET /api/token': { access: 'bearer' },
    'GET /api/mine': { access: 'signed-in' },
    'POST /api/things/:id/purge': { access: 'owner', body: 'none' },
  };
  const serve = (env: Config['env'], groups: string[] = ADMITTED) => {
    const app = bare(rules, env, groups);
    for (const url of ['/api/open', '/api/probe', '/api/token', '/api/mine'])
      app.get(url, answered, ok);
    app.post('/api/things/:id/purge', { schema: { params: ID, ...answered.schema } }, ok);
    return app;
  };
  const as = (groups?: string) => ({
    ...owner,
    ...(groups === undefined ? {} : { 'x-authentik-groups': groups }),
  });

  it('serves an identity in one of the groups, as the edge joins them', async () => {
    const app = serve('production');
    for (const groups of [
      'authentik Admins|ao-users',
      'my-home-users',
      ' ao-users | my-home-users ',
    ]) {
      const res = await app.inject({ method: 'GET', url: '/api/mine', headers: as(groups) });
      expect([groups, res.statusCode]).toEqual([groups, 200]);
    }
  });

  it('refuses an identity in none of the groups, or without groups, before the route', async () => {
    const app = serve('production');
    for (const groups of [undefined, '', 'ao-users', 'authentik admins', 'my-home-users-x']) {
      const res = await app.inject({ method: 'GET', url: '/api/mine', headers: as(groups) });
      expect([groups, res.statusCode, res.json<{ message: string }>().message]).toEqual([
        groups,
        403,
        NOT_ADMITTED,
      ]);
    }
    const purge = await app.inject({
      method: 'POST',
      url: '/api/things/1/purge',
      headers: { ...as('ao-users'), 'content-type': 'application/json' },
      payload: '{not json',
    });
    expect(purge.statusCode).toBe(403);
  });

  it('leaves the routes that need no identity alone', async () => {
    const app = serve('production');
    for (const url of ['/api/open', '/api/probe', '/api/token']) {
      const res = await app.inject({ method: 'GET', url, headers: as('ao-users') });
      expect([url, res.statusCode]).toEqual([url, 200]);
    }
  });

  it('applies outside production too, but leaves a request without an identity to the rules before', async () => {
    const app = serve('test');
    expect((await app.inject({ method: 'GET', url: '/api/mine' })).statusCode).toBe(200);
    const res = await app.inject({ method: 'GET', url: '/api/mine', headers: as('ao-users') });
    expect(res.statusCode).toBe(403);
  });

  it('checks no group when none is required', async () => {
    const app = serve('production', []);
    const res = await app.inject({ method: 'GET', url: '/api/mine', headers: as('ao-users') });
    expect(res.statusCode).toBe(200);
  });

  it('is read from a comma-separated list', () => {
    const base = { NODE_ENV: 'production', MCP_ENABLED: 'false' };
    expect(loadConfig(base).requiredGroups).toEqual([]);
    expect(
      loadConfig({ ...base, API_REQUIRED_GROUPS: 'authentik Admins, my-home-users,' })
        .requiredGroups,
    ).toEqual(ADMITTED);
  });
});

type Seen = { key: string; method: string; url: string };

async function routesOf(env: NodeJS.ProcessEnv) {
  const cfg = loadConfig({
    LOG_LEVEL: 'silent',
    PGLITE_DIR: 'memory://',
    MCP_APP_ENABLED: 'false',
    ...env,
  });
  const logger = pino({ level: 'silent' });
  const database = createDatabase(cfg, logger);
  const seen: Seen[] = [];
  const app = await buildApp(cfg, database, logger, {
    describe: async (instance) => {
      instance.addHook('onRoute', (route) => {
        if (route.method === 'HEAD') return;
        const method = Array.isArray(route.method) ? 'GET' : route.method;
        seen.push({ key: routeKey(route.method, route.url), method, url: route.url });
      });
    },
  });
  await app.ready();
  return { app, seen, close: () => app.close().then(() => database.close()) };
}

describe('the manifest of this api (apps/api/route-access.json)', () => {
  it('names only routes the api serves, with MCP on or off', async () => {
    const keys = new Set<string>();
    for (const mcp of ['true', 'false']) {
      const { seen, close } = await routesOf({ NODE_ENV: 'test', MCP_ENABLED: mcp });
      for (const { key } of seen) keys.add(key);
      await close();
    }
    expect(Object.keys(ROUTE_ACCESS).filter((key) => !keys.has(key))).toEqual([]);
  });

  it('in production, refuses every route that needs an identity when there is none', async () => {
    const { app, seen, close } = await routesOf({
      NODE_ENV: 'production',
      MCP_ENABLED: 'true',
      PUBLIC_ORIGIN: 'https://home.example',
    });
    try {
      const open: string[] = [];
      for (const { key, method, url } of seen) {
        const access = ROUTE_ACCESS[key]?.access;
        if (access === undefined) throw new Error(`${key} is not in the manifest`);
        if (NO_IDENTITY.includes(access)) {
          open.push(`${access} ${key}`);
          continue;
        }
        const filled = url.replace(/:(\w+)/g, 'x');
        const res = await app.inject({ method: method as 'GET', url: filled });
        expect([key, res.statusCode]).toEqual([key, 403]);
      }
      expect(open.sort()).toEqual([
        'bearer ALL /api/mcp',
        'probe GET /api/health',
        'public ALL /.well-known/oauth-authorization-server',
        'public ALL /.well-known/oauth-protected-resource',
        'public ALL /.well-known/oauth-protected-resource/api/mcp',
        'public ALL /api/oauth/register',
        'public ALL /api/oauth/token',
        'public GET /api/health/live',
      ]);
      const mcp = await app.inject({ method: 'POST', url: '/api/mcp', payload: {} });
      expect(mcp.statusCode).toBe(401);
    } finally {
      await close();
    }
  });
});

describe('the groups this api admits, on every route', () => {
  it('refuses an identity in none of them on every route that needs an identity', async () => {
    const { app, seen, close } = await routesOf({
      NODE_ENV: 'production',
      MCP_ENABLED: 'true',
      PUBLIC_ORIGIN: 'https://home.example',
      API_REQUIRED_GROUPS: 'authentik Admins,my-home-users',
    });
    try {
      for (const { key, method, url } of seen) {
        const access = ROUTE_ACCESS[key]?.access;
        if (access === undefined || NO_IDENTITY.includes(access)) continue;
        const res = await app.inject({
          method: method as 'GET',
          url: url.replace(/:(\w+)/g, 'x'),
          headers: { 'x-authentik-username': 'stranger', 'x-authentik-groups': 'ao-users' },
        });
        expect([key, res.statusCode]).toEqual([key, 403]);
      }
    } finally {
      await close();
    }
  });
});

describe('ALLOW_NO_IDENTITY', () => {
  const base = { NODE_ENV: 'production', MCP_ENABLED: 'false' };

  it('is off in the production image unless a stack without an edge turns it on', () => {
    expect(loadConfig(base).identityRequired).toBe(true);
    expect(loadConfig({ ...base, ALLOW_NO_IDENTITY: 'true' }).identityRequired).toBe(false);
    expect(loadConfig({ NODE_ENV: 'development' }).identityRequired).toBe(false);
  });

  it('can never be turned on in staging or production', () => {
    for (const name of ['staging', 'production']) {
      expect(() =>
        loadConfig({ ...base, ALLOW_NO_IDENTITY: 'true', ENVIRONMENT_NAME: name }),
      ).toThrow(`ALLOW_NO_IDENTITY is for a stack without an edge, never ${name}`);
    }
  });
});
