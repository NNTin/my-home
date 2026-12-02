import {
  AuthorizationServerMetadata,
  ConsentResponse,
  OAuthError,
  PendingRequest,
  ProtectedResourceMetadata,
  RegisterClientResponse,
  TokenResponse,
} from '@my-home/shared/access';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  accessStore,
  ACCESS_TOKEN_LIFETIME_MS,
  CODE_LIFETIME_MS,
  hashToken,
  pkceChallenge,
  REQUEST_LIFETIME_MS,
} from '../src/db/access';
import { clients, events, grants, pending, tokens } from '../src/db/access-schema';
import type { ClientDocumentResult } from '../src/routes/client-document';
import { REGISTRATIONS_PER_IP } from '../src/routes/oauth';
import { clearAccess, createTestApp } from './helpers';

const ORIGIN = 'https://home.test';
const RESOURCE = `${ORIGIN}/api/mcp`;
const OWNER = { 'x-authentik-username': 'the-owner' };
const OTHER = { 'x-authentik-username': 'someone-else' };
const REDIRECT = 'https://client.test/callback';
const VERIFIER = 'verifier-0123456789-0123456789-0123456789-abc';
const CHALLENGE = pkceChallenge(VERIFIER);
const DOCUMENT_CLIENT = 'https://client.test/oauth/client.json';
const DAY_MS = 24 * 60 * 60 * 1000;

describe('the authorization server', () => {
  let ctx: Awaited<ReturnType<typeof createTestApp>>;
  let clock: Date;
  let ip: number;
  let fetched: string[];
  let documentAnswer: ClientDocumentResult;
  const now = () => clock;
  const store = () => accessStore(ctx.database.db, { resource: RESOURCE, retentionDays: 30, now });

  const call = (
    method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'OPTIONS' | 'HEAD',
    url: string,
    options: {
      headers?: Record<string, string>;
      json?: unknown;
      form?: Record<string, string>;
    } = {},
  ) =>
    ctx.app.inject({
      method,
      url,
      headers: {
        ...(options.form ? { 'content-type': 'application/x-www-form-urlencoded' } : {}),
        ...options.headers,
      },
      ...(options.json !== undefined ? { payload: options.json as object } : {}),
      ...(options.form ? { payload: new URLSearchParams(options.form).toString() } : {}),
    });

  const register = async (body: Record<string, unknown> = {}) => {
    const response = await call('POST', '/api/oauth/register', {
      headers: { 'x-forwarded-for': `198.51.100.${ip++ % 250}` },
      json: { client_name: 'Fixture client', redirect_uris: [REDIRECT], ...body },
    });
    return response;
  };
  const clientId = async () => RegisterClientResponse.parse((await register()).json()).client_id;

  const authorize = (
    params: Record<string, string | undefined>,
    headers: Record<string, string> = OWNER,
  ) => {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params))
      if (value !== undefined) query.set(key, value);
    return call('GET', `/api/oauth/authorize?${query}`, { headers });
  };
  const asked = (client: string, overrides: Record<string, string | undefined> = {}) => ({
    response_type: 'code',
    client_id: client,
    redirect_uri: REDIRECT,
    code_challenge: CHALLENGE,
    code_challenge_method: 'S256',
    state: 'state-1',
    ...overrides,
  });
  const requestId = async (client: string, overrides: Record<string, string | undefined> = {}) => {
    const response = await authorize(asked(client, overrides));
    expect(response.statusCode).toBe(302);
    const location = new URL(response.headers.location as string, ORIGIN);
    expect(location.pathname).toBe('/connect/allow');
    expect(location.searchParams.get('error')).toBeNull();
    return location.searchParams.get('request')!;
  };
  const refusedWith = async (
    params: Record<string, string | undefined>,
    headers: Record<string, string> = OWNER,
  ) => {
    const before = (await ctx.database.db.select().from(pending)).length;
    const response = await authorize(params, headers);
    expect(response.statusCode).toBe(302);
    const location = new URL(response.headers.location as string, ORIGIN);
    expect(location.origin).toBe(ORIGIN);
    expect(location.pathname).toBe('/connect/allow');
    expect((await ctx.database.db.select().from(pending)).length).toBe(before);
    return location.searchParams.get('error');
  };

  const consent = (body: unknown, headers: Record<string, string> = { ...OWNER, origin: ORIGIN }) =>
    call('POST', '/api/oauth/consent', { headers, json: body });
  const allow = async (id: string, overrides: Record<string, unknown> = {}) => {
    const response = await consent({
      requestId: id,
      decision: 'allow',
      scopes: ['home:read'],
      expiresIn: '30d',
      ...overrides,
    });
    expect(response.statusCode, response.body).toBe(200);
    return new URL(ConsentResponse.parse(response.json()).redirectTo);
  };
  const codeFor = async (client: string, overrides: Record<string, unknown> = {}) =>
    (await allow(await requestId(client), overrides)).searchParams.get('code')!;

  const token = (form: Record<string, string>, headers: Record<string, string> = {}) =>
    call('POST', '/api/oauth/token', { form, headers });
  const exchange = (client: string, code: string, overrides: Record<string, string> = {}) =>
    token({
      grant_type: 'authorization_code',
      client_id: client,
      code,
      code_verifier: VERIFIER,
      redirect_uri: REDIRECT,
      ...overrides,
    });
  const refresh = (client: string, refreshToken: string) =>
    token({ grant_type: 'refresh_token', client_id: client, refresh_token: refreshToken });
  const connected = async (overrides: Record<string, unknown> = {}) => {
    const client = await clientId();
    const response = await exchange(client, await codeFor(client, overrides));
    expect(response.statusCode, response.body).toBe(200);
    return { client, tokens: TokenResponse.parse(response.json()) };
  };
  const invalidGrant = (response: Awaited<ReturnType<typeof token>>) => {
    expect(response.statusCode).toBe(400);
    expect(response.headers['cache-control']).toBe('no-store');
    const body = OAuthError.parse(response.json());
    expect(body.error).toBe('invalid_grant');
    return body.error_description;
  };
  const onlyGrant = async () => {
    const rows = await ctx.database.db.select().from(grants);
    expect(rows).toHaveLength(1);
    return rows[0]!;
  };

  beforeAll(async () => {
    ctx = await createTestApp(
      { MCP_ENABLED: 'true', PUBLIC_ORIGIN: ORIGIN, ENVIRONMENT_NAME: 'staging' },
      {
        now,
        documents: {
          fetch: async (id) => {
            fetched.push(id);
            return documentAnswer;
          },
        },
      },
    );
    ip = 1;
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  beforeEach(async () => {
    await clearAccess(ctx);
    clock = new Date('2026-12-01T10:00:00.000Z');
    fetched = [];
    documentAnswer = {
      ok: true,
      document: {
        client_id: DOCUMENT_CLIENT,
        client_name: 'Document client',
        redirect_uris: [REDIRECT],
      },
    };
  });

  describe('metadata', () => {
    it('describes the authorization server (RFC 8414)', async () => {
      const response = await call('GET', '/.well-known/oauth-authorization-server');
      expect(response.statusCode).toBe(200);
      expect(response.headers['access-control-allow-origin']).toBe('*');
      expect(AuthorizationServerMetadata.parse(response.json())).toEqual({
        issuer: ORIGIN,
        authorization_endpoint: `${ORIGIN}/api/oauth/authorize`,
        token_endpoint: `${ORIGIN}/api/oauth/token`,
        registration_endpoint: `${ORIGIN}/api/oauth/register`,
        response_types_supported: ['code'],
        grant_types_supported: ['authorization_code', 'refresh_token'],
        code_challenge_methods_supported: ['S256'],
        token_endpoint_auth_methods_supported: ['none'],
        client_id_metadata_document_supported: true,
        scopes_supported: ['home:read'],
      });
    });

    it.each([
      '/.well-known/oauth-protected-resource',
      '/.well-known/oauth-protected-resource/api/mcp',
    ])('describes the protected resource at %s (RFC 9728)', async (path) => {
      const response = await call('GET', path);
      expect(response.statusCode).toBe(200);
      expect(ProtectedResourceMetadata.parse(response.json())).toEqual({
        resource: RESOURCE,
        authorization_servers: [ORIGIN],
        bearer_methods_supported: ['header'],
        scopes_supported: ['home:read'],
        resource_name: 'my-home (staging)',
      });
    });
  });

  describe('the public paths', () => {
    const paths = [
      { url: '/api/oauth/token', served: 'POST' },
      { url: '/api/oauth/register', served: 'POST' },
      { url: '/.well-known/oauth-protected-resource', served: 'GET' },
      { url: '/.well-known/oauth-protected-resource/api/mcp', served: 'GET' },
      { url: '/.well-known/oauth-authorization-server', served: 'GET' },
    ] as const;

    it.each(paths)('$url answers the CORS preflight', async ({ url, served }) => {
      const response = await call('OPTIONS', url, {
        headers: { origin: 'https://inspector.test', 'access-control-request-method': served },
      });
      expect(response.statusCode).toBe(204);
      expect(response.headers['access-control-allow-origin']).toBe('*');
      expect(response.headers['access-control-allow-methods']).toBe(`${served}, OPTIONS`);
      expect(response.headers['access-control-allow-headers']).toBe(
        'Authorization, Content-Type, Mcp-Protocol-Version, Mcp-Session-Id',
      );
      expect(response.headers['access-control-allow-credentials']).toBeUndefined();
    });

    it.each(paths)('$url answers 405 with Allow to every other method', async ({ url, served }) => {
      for (const method of ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'] as const) {
        if (method === served) continue;
        const response = await call(method, url);
        expect(response.statusCode, `${method} ${url}`).toBe(405);
        expect(response.headers.allow).toBe(`${served}, OPTIONS`);
      }
    });
  });

  describe('dynamic client registration', () => {
    it('registers a public client and never answers a secret', async () => {
      const response = await register({
        client_uri: 'https://client.test',
        logo_uri: 'https://client.test/logo.png',
        token_endpoint_auth_method: 'client_secret_basic',
        grant_types: ['authorization_code'],
      });
      expect(response.statusCode).toBe(201);
      expect(response.headers['cache-control']).toBe('no-store');
      const body = RegisterClientResponse.parse(response.json());
      expect(body).toMatchObject({
        client_name: 'Fixture client',
        redirect_uris: [REDIRECT],
        client_uri: 'https://client.test',
        logo_uri: 'https://client.test/logo.png',
        token_endpoint_auth_method: 'none',
      });
      expect(body.client_id).toMatch(/^mhc_/);
      expect(response.body).not.toContain('secret');
      expect(fetched).toEqual([]);
    });

    it.each([
      'http://localhost:53124/callback',
      'http://127.0.0.1:8976/oauth/callback',
      'https://claude.ai/api/mcp/auth_callback',
    ])('accepts the redirect address %s', async (uri) => {
      expect((await register({ redirect_uris: [uri] })).statusCode).toBe(201);
    });

    it.each([
      'http://client.test/callback',
      'http://192.168.1.4/callback',
      'ftp://client.test/callback',
      'myapp://callback',
      'https://client.test/callback#fragment',
      'nonsense',
    ])('refuses the redirect address %s', async (uri) => {
      const response = await register({ redirect_uris: [REDIRECT, uri] });
      expect(response.statusCode).toBe(400);
      expect(OAuthError.parse(response.json()).error).toBe('invalid_redirect_uri');
      expect(await ctx.database.db.select().from(clients)).toEqual([]);
    });

    it.each([
      {},
      { client_name: '' },
      { client_name: 'No addresses', redirect_uris: [] },
      { client_name: 'Not a list', redirect_uris: REDIRECT },
    ])('refuses the registration %j', async (body) => {
      const response = await call('POST', '/api/oauth/register', {
        headers: { 'x-forwarded-for': '198.51.100.251' },
        json: body,
      });
      expect(response.statusCode).toBe(400);
      expect(OAuthError.parse(response.json()).error).toBe('invalid_client_metadata');
    });

    it.each([
      { client_uri: 'javascript:alert(1)' },
      { client_uri: 'http://client.test' },
      { logo_uri: 'data:image/png;base64,AAAA' },
      { client_uri: 'not an address' },
      { client_uri: '', logo_uri: 42 },
    ])('registers, but keeps no link that is not https: %j', async (body) => {
      const response = await register(body);
      expect(response.statusCode).toBe(201);
      const answered = RegisterClientResponse.parse(response.json());
      expect(answered.client_uri).toBeUndefined();
      expect(answered.logo_uri).toBeUndefined();
      expect(await ctx.database.db.select().from(clients)).toMatchObject([
        { uri: null, logoUri: null },
      ]);
    });

    it('answers a body it cannot parse with the CORS header, so a browser sees the error', async () => {
      for (const url of ['/api/oauth/register', '/api/oauth/token']) {
        const response = await ctx.app.inject({
          method: 'POST',
          url,
          headers: { 'content-type': 'application/json', origin: 'https://inspector.test' },
          payload: '{ not json',
        });
        expect(response.statusCode).toBe(400);
        expect(response.headers['access-control-allow-origin']).toBe('*');
      }
    });

    it('is limited per address', async () => {
      const from = { 'x-forwarded-for': '203.0.113.77, 10.0.0.1' };
      const send = () =>
        call('POST', '/api/oauth/register', {
          headers: from,
          json: { client_name: 'Many', redirect_uris: [REDIRECT] },
        });
      for (let i = 0; i < REGISTRATIONS_PER_IP; i++) expect((await send()).statusCode).toBe(201);
      const limited = await send();
      expect(limited.statusCode).toBe(429);
      expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0);
      expect((await register()).statusCode).toBe(201);
      clock = new Date(clock.getTime() + 61 * 60 * 1000);
      expect((await send()).statusCode).toBe(201);
    });

    it('purges a client never used within 30 days, and keeps one that was', async () => {
      const unused = await clientId();
      const { client: used } = await connected({ expiresIn: 'never' });
      clock = new Date(clock.getTime() + 31 * DAY_MS);
      await clientId();
      const left = (await ctx.database.db.select().from(clients)).map((c) => c.clientId);
      expect(left).not.toContain(unused);
      expect(left).toContain(used);
    });
  });

  describe('authorize', () => {
    it('stores a valid request for five minutes and sends the person to the consent page', async () => {
      const client = await clientId();
      const id = await requestId(client, { scope: 'home:read', resource: RESOURCE });
      const [row] = await ctx.database.db.select().from(pending);
      expect(row).toMatchObject({
        id,
        kind: 'request',
        clientId: client,
        redirectUri: REDIRECT,
        codeChallenge: CHALLENGE,
        scopes: ['home:read'],
        state: 'state-1',
        username: 'the-owner',
      });
      expect(row!.expiresAt.getTime() - clock.getTime()).toBe(REQUEST_LIFETIME_MS);

      const shown = await call('GET', `/api/oauth/requests/${id}`, { headers: OWNER });
      expect(PendingRequest.parse(shown.json())).toEqual({
        id,
        client: { name: 'Fixture client', uri: null, registration: 'dynamic' },
        redirectUri: REDIRECT,
        redirectHost: 'client.test',
        scopes: ['home:read'],
        expiresAt: row!.expiresAt.toISOString(),
      });
    });

    it('means home:read when no scope is named', async () => {
      const id = await requestId(await clientId(), { scope: undefined });
      const [row] = await ctx.database.db.select().from(pending);
      expect(row).toMatchObject({ id, scopes: ['home:read'] });
    });

    it('is refused without an Authentik identity, whatever the request declares', async () => {
      const client = await clientId();
      expect(await refusedWith(asked(client), {})).toBe('not-signed-in');
      expect(await refusedWith(asked(client), { 'x-my-home-actor': 'owner' })).toBe(
        'not-signed-in',
      );
      const id = await requestId(client);
      expect((await call('GET', `/api/oauth/requests/${id}`)).statusCode).toBe(403);
    });

    it('shows a pending request only to the person who started it, and not after five minutes', async () => {
      const id = await requestId(await clientId());
      expect((await call('GET', `/api/oauth/requests/${id}`, { headers: OTHER })).statusCode).toBe(
        404,
      );
      expect(
        (await call('GET', '/api/oauth/requests/unknown', { headers: OWNER })).statusCode,
      ).toBe(404);
      clock = new Date(clock.getTime() + REQUEST_LIFETIME_MS);
      expect((await call('GET', `/api/oauth/requests/${id}`, { headers: OWNER })).statusCode).toBe(
        404,
      );
    });

    it('never redirects an invalid request to the client: it shows the error page', async () => {
      const client = await clientId();
      const cases: [Record<string, string | undefined>, string][] = [
        [asked('mhc_unknown'), 'unknown-client'],
        [asked(client, { client_id: undefined }), 'unknown-client'],
        [asked(client, { redirect_uri: 'https://evil.test/callback' }), 'redirect-uri'],
        [asked(client, { redirect_uri: undefined }), 'redirect-uri'],
        [asked(client, { response_type: 'token' }), 'response-type'],
        [asked(client, { response_type: undefined }), 'response-type'],
        [asked(client, { code_challenge_method: 'plain' }), 'pkce'],
        [asked(client, { code_challenge_method: undefined }), 'pkce'],
        [asked(client, { code_challenge: undefined }), 'pkce'],
        [asked(client, { code_challenge: 'short' }), 'pkce'],
        [asked(client, { resource: 'https://home.nntin.example/api/mcp' }), 'resource'],
        [asked(client, { resource: ORIGIN }), 'resource'],
        [asked(client, { scope: 'home:read photos:read' }), 'scope'],
        [asked(client, { scope: 'admin' }), 'scope'],
      ];
      for (const [params, error] of cases) {
        expect(await refusedWith(params), JSON.stringify(params)).toBe(error);
      }
      expect(fetched).toEqual([]);
    });

    it('accepts a loopback redirect address on any port', async () => {
      const response = await register({ redirect_uris: ['http://127.0.0.1:1234/callback'] });
      const client = RegisterClientResponse.parse(response.json()).client_id;
      await requestId(client, { redirect_uri: 'http://127.0.0.1:60123/callback' });
      expect(
        await refusedWith(asked(client, { redirect_uri: 'http://127.0.0.1:60123/other' })),
      ).toBe('redirect-uri');
      expect(
        await refusedWith(asked(client, { redirect_uri: 'http://localhost:60123/callback' })),
      ).toBe('redirect-uri');
    });
  });

  describe('a client that is a metadata document', () => {
    it('is fetched in authorize, by a signed-in person only, and stored', async () => {
      expect(await refusedWith(asked(DOCUMENT_CLIENT), {})).toBe('not-signed-in');
      expect(fetched).toEqual([]);
      const id = await requestId(DOCUMENT_CLIENT);
      expect(fetched).toEqual([DOCUMENT_CLIENT]);
      const shown = await call('GET', `/api/oauth/requests/${id}`, { headers: OWNER });
      expect(shown.json().client).toEqual({
        name: 'Document client',
        uri: null,
        registration: 'metadata',
      });
    });

    it('is refused when its document is unreachable, names another client or another address', async () => {
      documentAnswer = { ok: false, reason: 'client-unreachable' };
      expect(await refusedWith(asked(DOCUMENT_CLIENT))).toBe('client-unreachable');
      documentAnswer = { ok: false, reason: 'client-mismatch' };
      expect(await refusedWith(asked(DOCUMENT_CLIENT))).toBe('client-mismatch');
      documentAnswer = {
        ok: true,
        document: {
          client_id: DOCUMENT_CLIENT,
          client_name: 'Document client',
          redirect_uris: ['https://client.test/elsewhere'],
        },
      };
      expect(await refusedWith(asked(DOCUMENT_CLIENT))).toBe('redirect-uri');
      documentAnswer = {
        ok: true,
        document: {
          client_id: DOCUMENT_CLIENT,
          client_name: 'Document client',
          redirect_uris: ['http://client.test/callback'],
        },
      };
      expect(
        await refusedWith(asked(DOCUMENT_CLIENT, { redirect_uri: 'http://client.test/callback' })),
      ).toBe('client-unreachable');
    });

    it('is never fetched by the token endpoint or by registration', async () => {
      const code = await codeFor(DOCUMENT_CLIENT);
      expect(fetched).toEqual([DOCUMENT_CLIENT]);
      const issued = await exchange(DOCUMENT_CLIENT, code);
      expect(issued.statusCode).toBe(200);
      const { refresh_token } = TokenResponse.parse(issued.json());
      expect((await refresh(DOCUMENT_CLIENT, refresh_token)).statusCode).toBe(200);
      invalidGrant(await exchange('https://other.test/client.json', 'unknown-code'));
      invalidGrant(await refresh('https://other.test/client.json', 'mhr_unknown'));
      await register({ client_uri: 'https://other.test/client.json' });
      const asId = await call('POST', '/api/oauth/register', {
        headers: { 'x-forwarded-for': '198.51.100.252' },
        json: {
          client_id: 'https://other.test/client.json',
          client_name: 'Named itself',
          redirect_uris: [REDIRECT],
        },
      });
      expect(RegisterClientResponse.parse(asId.json()).client_id).toMatch(/^mhc_/);
      expect(fetched).toEqual([DOCUMENT_CLIENT]);
    });
  });

  describe('consent', () => {
    it('creates the grant and a code of 60 seconds, and redirects to the client with code and state', async () => {
      const client = await clientId();
      const back = await allow(await requestId(client));
      expect(`${back.origin}${back.pathname}`).toBe(REDIRECT);
      expect(back.searchParams.get('state')).toBe('state-1');
      expect(back.searchParams.get('iss')).toBe(ORIGIN);
      const code = back.searchParams.get('code')!;
      const grant = await onlyGrant();
      expect(grant).toMatchObject({
        kind: 'connection',
        name: 'Fixture client',
        clientId: client,
        grantedBy: 'the-owner',
        grantedAs: 'owner',
        scopes: ['home:read'],
        resource: RESOURCE,
        revokedAt: null,
      });
      expect(grant.expiresAt!.getTime() - clock.getTime()).toBe(30 * DAY_MS);
      const rows = await ctx.database.db.select().from(pending);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ id: hashToken(code), kind: 'code', grantId: grant.id });
      expect(rows[0]!.expiresAt.getTime() - clock.getTime()).toBe(CODE_LIFETIME_MS);
      expect(JSON.stringify(rows)).not.toContain(code);
      expect(await ctx.database.db.select().from(events)).toMatchObject([
        { grantId: grant.id, action: 'created', by: 'the-owner', actor: 'owner' },
      ]);
    });

    it('lasts as long as the person chose: until revoked, some days or a date', async () => {
      const client = await clientId();
      await allow(await requestId(client), { expiresIn: 'never' });
      expect((await onlyGrant()).expiresAt).toBeNull();
      await clearAccess(ctx, { keepClients: true });
      await allow(await requestId(client), { expiresIn: '7d' });
      expect((await onlyGrant()).expiresAt!.getTime() - clock.getTime()).toBe(7 * DAY_MS);
      await clearAccess(ctx, { keepClients: true });
      await allow(await requestId(client), {
        expiresIn: undefined,
        expiresAt: '2027-03-01T00:00:00.000Z',
      });
      expect((await onlyGrant()).expiresAt!.toISOString()).toBe('2027-03-01T00:00:00.000Z');
    });

    it('records an agent as the one who granted', async () => {
      const id = await requestId(await clientId());
      const bot = { 'x-authentik-username': 'nntin-bot' };
      const started = await authorize(asked(await clientId()), bot);
      const own = new URL(started.headers.location as string, ORIGIN).searchParams.get('request')!;
      expect(
        (await consent({ requestId: id, decision: 'deny' }, { ...bot, origin: ORIGIN })).statusCode,
      ).toBe(404);
      const response = await consent(
        { requestId: own, decision: 'allow', scopes: ['home:read'], expiresIn: '7d' },
        { ...bot, origin: ORIGIN },
      );
      expect(response.statusCode).toBe(200);
      expect(await onlyGrant()).toMatchObject({ grantedBy: 'nntin-bot', grantedAs: 'agent' });
    });

    it('redirects a denial with access_denied and grants nothing', async () => {
      const response = await consent({
        requestId: await requestId(await clientId()),
        decision: 'deny',
      });
      const back = new URL(ConsentResponse.parse(response.json()).redirectTo);
      expect(back.searchParams.get('error')).toBe('access_denied');
      expect(back.searchParams.get('state')).toBe('state-1');
      expect(back.searchParams.get('code')).toBeNull();
      expect(await ctx.database.db.select().from(grants)).toEqual([]);
      expect(await ctx.database.db.select().from(pending)).toEqual([]);
    });

    it('is refused from another origin, and without an origin that is not same-origin', async () => {
      const id = await requestId(await clientId());
      const body = { requestId: id, decision: 'allow', scopes: ['home:read'], expiresIn: '30d' };
      for (const headers of [
        { ...OWNER, origin: 'https://evil.test' },
        { ...OWNER, origin: 'https://home.test.evil.test' },
        { ...OWNER, origin: 'null' },
        { ...OWNER },
        { ...OWNER, 'sec-fetch-site': 'cross-site' },
        { ...OWNER, 'sec-fetch-site': 'same-site' },
      ]) {
        const response = await consent(body, headers);
        expect(response.statusCode, JSON.stringify(headers)).toBe(403);
        expect(response.json().message).toContain('Nothing was granted');
      }
      expect(await ctx.database.db.select().from(grants)).toEqual([]);
      const sameOrigin = await consent(body, { ...OWNER, 'sec-fetch-site': 'same-origin' });
      expect(sameOrigin.statusCode).toBe(200);
    });

    it('is refused for another person, without an identity, and after five minutes', async () => {
      const id = await requestId(await clientId());
      const body = { requestId: id, decision: 'allow', scopes: ['home:read'], expiresIn: '30d' };
      expect((await consent(body, { ...OTHER, origin: ORIGIN })).statusCode).toBe(404);
      expect((await consent(body, { origin: ORIGIN })).statusCode).toBe(403);
      clock = new Date(clock.getTime() + REQUEST_LIFETIME_MS);
      expect((await consent(body)).statusCode).toBe(404);
      expect(await ctx.database.db.select().from(grants)).toEqual([]);
    });

    it('is refused with no scope ticked, an unknown scope, no lifetime or a past date', async () => {
      const id = await requestId(await clientId());
      const base = { requestId: id, decision: 'allow' };
      for (const body of [
        { ...base, scopes: [], expiresIn: '30d' },
        { ...base, expiresIn: '30d' },
        { ...base, scopes: ['photos:read'], expiresIn: '30d' },
        { ...base, scopes: ['home:read'] },
        { ...base, scopes: ['home:read'], expiresIn: '1h' },
        { ...base, scopes: ['home:read'], expiresIn: '30d', expiresAt: '2027-01-01T00:00:00Z' },
        { ...base, scopes: ['home:read'], expiresAt: '2026-11-30T00:00:00Z' },
      ]) {
        expect((await consent(body)).statusCode, JSON.stringify(body)).toBe(400);
      }
      expect(await ctx.database.db.select().from(grants)).toEqual([]);
      expect((await consent({ ...base, scopes: ['home:read'], expiresIn: '30d' })).statusCode).toBe(
        200,
      );
    });

    it('answers a request once', async () => {
      const id = await requestId(await clientId());
      await allow(id);
      const again = await consent({
        requestId: id,
        decision: 'allow',
        scopes: ['home:read'],
        expiresIn: '30d',
      });
      expect(again.statusCode).toBe(404);
      expect(await ctx.database.db.select().from(grants)).toHaveLength(1);
    });
  });

  describe('the token endpoint', () => {
    it('exchanges a code and its verifier for an access token of an hour and a refresh token', async () => {
      const { tokens: issued } = await connected();
      expect(issued).toMatchObject({ token_type: 'Bearer', expires_in: 3600, scope: 'home:read' });
      expect(issued.access_token).toMatch(/^mha_[A-Za-z0-9_-]{43}$/);
      expect(issued.refresh_token).toMatch(/^mhr_[A-Za-z0-9_-]{43}$/);
      const grant = await onlyGrant();
      const rows = await ctx.database.db.select().from(tokens);
      expect(rows.map((t) => [t.kind, t.hash]).sort()).toEqual(
        [
          ['access', hashToken(issued.access_token)],
          ['refresh', hashToken(issued.refresh_token)],
        ].sort(),
      );
      expect(JSON.stringify(rows)).not.toContain(issued.access_token.slice(4));
      const principal = await store().authenticate(issued.access_token);
      expect(principal).toMatchObject({
        grantId: grant.id,
        grantKind: 'connection',
        username: 'the-owner',
        actor: 'owner',
        scopes: ['home:read'],
      });
      expect(await store().authenticate(issued.refresh_token)).toBeUndefined();
      clock = new Date(clock.getTime() + ACCESS_TOKEN_LIFETIME_MS);
      expect(await store().authenticate(issued.access_token)).toBeUndefined();
    });

    it('takes a JSON body too, and ignores an identity header', async () => {
      const client = await clientId();
      const code = await codeFor(client);
      const response = await call('POST', '/api/oauth/token', {
        headers: { 'x-authentik-username': 'forged', 'x-my-home-actor': 'agent' },
        json: {
          grant_type: 'authorization_code',
          client_id: client,
          code,
          code_verifier: VERIFIER,
          redirect_uri: REDIRECT,
        },
      });
      expect(response.statusCode).toBe(200);
      expect(await onlyGrant()).toMatchObject({ grantedBy: 'the-owner', grantedAs: 'owner' });
    });

    it('refuses a wrong verifier, and the right one still works afterwards', async () => {
      const client = await clientId();
      const code = await codeFor(client);
      invalidGrant(await exchange(client, code, { code_verifier: `${VERIFIER}x` }));
      invalidGrant(await exchange(client, code, { code_verifier: 'too short' }));
      expect((await exchange(client, code)).statusCode).toBe(200);
    });

    it('revokes the grant when a code is used twice', async () => {
      const client = await clientId();
      const code = await codeFor(client);
      const first = TokenResponse.parse((await exchange(client, code)).json());
      expect(invalidGrant(await exchange(client, code))).toContain('used already');
      const grant = await onlyGrant();
      expect(grant.revokedAt).not.toBeNull();
      expect(grant.revokedBy).toBe('system');
      expect(await store().authenticate(first.access_token)).toBeUndefined();
      invalidGrant(await refresh(client, first.refresh_token));
    });

    it('refuses another redirect address, another client, an unknown and an expired code', async () => {
      const client = await clientId();
      const other = await clientId();
      const code = await codeFor(client);
      invalidGrant(await exchange(client, code, { redirect_uri: 'https://client.test/other' }));
      invalidGrant(await exchange(other, code));
      invalidGrant(await exchange(client, 'not-a-code'));
      clock = new Date(clock.getTime() + CODE_LIFETIME_MS);
      expect(invalidGrant(await exchange(client, code))).toContain('expired');
      expect((await onlyGrant()).revokedAt).toBeNull();
      expect(await ctx.database.db.select().from(tokens)).toEqual([]);
    });

    it('refuses a code whose grant was revoked meanwhile', async () => {
      const client = await clientId();
      const code = await codeFor(client);
      await store().revoke((await onlyGrant()).id, { username: 'the-owner', actor: 'owner' });
      invalidGrant(await exchange(client, code));
    });

    it('names what is missing, an unsupported grant type and another resource', async () => {
      const client = await clientId();
      const cases: [Record<string, string>, string][] = [
        [{ grant_type: 'authorization_code', client_id: client, code: 'x' }, 'invalid_request'],
        [
          {
            grant_type: 'authorization_code',
            code: 'x',
            code_verifier: VERIFIER,
            redirect_uri: REDIRECT,
          },
          'invalid_request',
        ],
        [{ grant_type: 'refresh_token', client_id: client }, 'invalid_request'],
        [{ grant_type: 'client_credentials', client_id: client }, 'unsupported_grant_type'],
        [{ client_id: client }, 'unsupported_grant_type'],
        [
          {
            grant_type: 'refresh_token',
            client_id: client,
            refresh_token: 'x',
            resource: 'https://other.test/api/mcp',
          },
          'invalid_target',
        ],
      ];
      for (const [form, error] of cases) {
        const response = await token(form);
        expect(response.statusCode).toBe(400);
        expect(OAuthError.parse(response.json()).error, JSON.stringify(form)).toBe(error);
      }
    });

    it('rotates the refresh token: a new pair, and the old refresh token is spent', async () => {
      const { client, tokens: first } = await connected();
      clock = new Date(clock.getTime() + 30 * 60 * 1000);
      const response = await refresh(client, first.refresh_token);
      expect(response.statusCode).toBe(200);
      const second = TokenResponse.parse(response.json());
      expect(second.access_token).not.toBe(first.access_token);
      expect(second.refresh_token).not.toBe(first.refresh_token);
      expect(second.expires_in).toBe(3600);
      expect(await store().authenticate(second.access_token)).toBeDefined();
      const [old] = (await ctx.database.db.select().from(tokens)).filter(
        (t) => t.hash === hashToken(first.refresh_token),
      );
      expect(old!.replacedBy).toBe(hashToken(second.refresh_token));
      const third = await refresh(client, second.refresh_token);
      expect(third.statusCode).toBe(200);
    });

    it('forgets a spent refresh token after the retention period, and still knows a newer one', async () => {
      const { client, tokens: first } = await connected({ expiresIn: 'never' });
      const second = TokenResponse.parse((await refresh(client, first.refresh_token)).json());
      clock = new Date(clock.getTime() + 31 * DAY_MS);
      const third = TokenResponse.parse((await refresh(client, second.refresh_token)).json());
      await store().purge();
      const left = (await ctx.database.db.select().from(tokens)).map((t) => t.hash);
      expect(left).not.toContain(hashToken(first.refresh_token));
      expect(left).toContain(hashToken(second.refresh_token));
      expect(left).toContain(hashToken(third.refresh_token));
      expect(invalidGrant(await refresh(client, first.refresh_token))).toContain('not known');
      expect((await onlyGrant()).revokedAt).toBeNull();
    });

    it('revokes the grant when an old refresh token is used again', async () => {
      const { client, tokens: first } = await connected();
      const second = TokenResponse.parse((await refresh(client, first.refresh_token)).json());
      expect(invalidGrant(await refresh(client, first.refresh_token))).toContain('used already');
      expect((await onlyGrant()).revokedAt).not.toBeNull();
      expect(await store().authenticate(second.access_token)).toBeUndefined();
      invalidGrant(await refresh(client, second.refresh_token));
    });

    it('refuses a refresh token from another client, an access token and an unknown one', async () => {
      const { client, tokens: issued } = await connected();
      invalidGrant(await refresh(await clientId(), issued.refresh_token));
      invalidGrant(await refresh(client, issued.access_token));
      invalidGrant(await refresh(client, 'mhr_unknown'));
      expect((await onlyGrant()).revokedAt).toBeNull();
      expect((await refresh(client, issued.refresh_token)).statusCode).toBe(200);
    });

    it('lets no token outlive its grant', async () => {
      const { client, tokens: first } = await connected({
        expiresIn: undefined,
        expiresAt: '2026-12-01T10:30:00.000Z',
      });
      expect(first.expires_in).toBe(1800);
      clock = new Date('2026-12-01T10:20:00.000Z');
      const second = TokenResponse.parse((await refresh(client, first.refresh_token)).json());
      expect(second.expires_in).toBe(600);
      clock = new Date('2026-12-01T10:30:00.000Z');
      expect(await store().authenticate(second.access_token)).toBeUndefined();
      invalidGrant(await refresh(client, second.refresh_token));
    });

    it('never extends a connection by refreshing', async () => {
      const { client, tokens: first } = await connected({ expiresIn: '7d' });
      const before = (await onlyGrant()).expiresAt!.getTime();
      clock = new Date(clock.getTime() + 6 * DAY_MS);
      const second = TokenResponse.parse((await refresh(client, first.refresh_token)).json());
      expect((await onlyGrant()).expiresAt!.getTime()).toBe(before);
      clock = new Date(clock.getTime() + DAY_MS);
      invalidGrant(await refresh(client, second.refresh_token));
    });
  });
});

describe('with MCP switched off', () => {
  it('has no OAuth, metadata or access route, and says so where the app asks', async () => {
    const ctx = await createTestApp({ MCP_ENABLED: 'false' });
    try {
      for (const [method, url] of [
        ['GET', '/.well-known/oauth-authorization-server'],
        ['GET', '/.well-known/oauth-protected-resource'],
        ['GET', '/.well-known/oauth-protected-resource/api/mcp'],
        ['POST', '/api/oauth/register'],
        ['POST', '/api/oauth/token'],
        ['GET', '/api/oauth/authorize'],
        ['POST', '/api/oauth/consent'],
        ['GET', '/api/oauth/requests/abc'],
        ['GET', '/api/access/grants'],
        ['POST', '/api/access/keys'],
        ['OPTIONS', '/api/oauth/token'],
      ] as const) {
        const response = await ctx.app.inject({ method, url });
        expect(response.statusCode, `${method} ${url}`).toBe(404);
      }
      const status = await ctx.app.inject({ method: 'GET', url: '/api/access/status' });
      expect(status.statusCode).toBe(200);
      expect(status.json()).toEqual({
        enabled: false,
        connections: 0,
        lastAccessAt: null,
        recent: false,
      });
    } finally {
      await ctx.app.close();
    }
  });
});
