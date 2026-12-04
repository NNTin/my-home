import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { LATEST_PROTOCOL_VERSION } from '@modelcontextprotocol/sdk/types.js';
import { catalog, HomeSeed } from '@my-home/shared';
import type { ScopeName } from '@my-home/shared/access';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { hashToken } from '../src/db/access';
import { grants, tokens } from '../src/db/access-schema';
import { runRelease } from '../src/db/release';
import { createRegistry, defineTool, type ToolDescriptor } from '../src/mcp/registry';
import { INSTRUCTIONS } from '../src/mcp/server';
import { TOOLS } from '../src/mcp/tools';
import { homesFolder } from '../src/paths';
import { createTestApp } from './helpers';
import { rowsOf } from '../src/db/rows';

const ORIGIN = 'https://home.test';
const RESOURCE = `${ORIGIN}/api/mcp`;
const OWNER = { 'x-authentik-username': 'the-owner' };
const KITCHEN = 'souterrain-kitchen';
const FRIDGE = 'souterrain-fridge-freezer-1';
const FORBIDDEN = [
  'lat',
  'lon',
  'latitude',
  'longitude',
  'address',
  'declination',
  'bearing',
  'sensors',
  'url',
  'thumbnail',
];
const seed = HomeSeed.parse(
  JSON.parse(await readFile(join(homesFolder, 'home.seed.json'), 'utf8')),
);

const secretTool = defineTool({
  name: 'read_secret',
  title: 'Secret',
  description: 'A tool of the tests that needs a scope nobody has.',
  scope: 'secret:read' as ScopeName,
  input: z.strictObject({}),
  output: z.strictObject({ secret: z.string() }),
  run: () => ({ secret: 'never answered' }),
});

const brokenTool = defineTool({
  name: 'break_things',
  title: 'Broken',
  description: 'A tool of the tests that fails with what must stay inside.',
  scope: 'secret:read' as ScopeName,
  input: z.strictObject({ how: z.enum(['throws', 'answers-wrong']) }),
  output: z.strictObject({ fine: z.boolean() }),
  run: (_, { how }) => {
    if (how === 'throws') throw new Error('Failed query: select "secret" from "access"."tokens"');
    return { fine: 'not a boolean' } as unknown as { fine: boolean };
  },
});

function keysOf(value: unknown, into = new Set<string>()): Set<string> {
  if (Array.isArray(value)) for (const item of value) keysOf(item, into);
  else if (value && typeof value === 'object') {
    for (const [key, inner] of Object.entries(value)) {
      into.add(key);
      keysOf(inner, into);
    }
  }
  return into;
}

interface CallResult {
  content: { type: string; text: string }[];
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
}

describe('the MCP endpoint', () => {
  let ctx: Awaited<ReturnType<typeof createTestApp>>;
  let clock: Date;
  let key: string;
  let grantId: string;
  let id = 0;
  const answers: unknown[] = [];
  const failures: { tool: string; error: unknown }[] = [];

  const send = (
    method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'OPTIONS' | 'HEAD',
    options: { token?: string | undefined; body?: unknown; headers?: Record<string, string> } = {},
  ) =>
    ctx.app.inject({
      method,
      url: '/api/mcp',
      headers: {
        ...(options.token === undefined ? {} : { authorization: `Bearer ${options.token}` }),
        ...(options.body === undefined ? {} : { 'content-type': 'application/json' }),
        ...options.headers,
      },
      ...(options.body === undefined ? {} : { payload: options.body as object }),
    });
  const rpc = async (method: string, params: unknown = {}, token: string = key) => {
    const response = await send('POST', {
      token,
      body: { jsonrpc: '2.0', id: ++id, method, params },
    });
    expect(response.statusCode, response.body).toBe(200);
    expect(response.headers['content-type']).toContain('application/json');
    const message = response.json() as {
      id: number;
      result?: unknown;
      error?: { code: number; message: string };
    };
    expect(message.id).toBe(id);
    return message;
  };
  const call = async (name: string, args: Record<string, unknown> = {}, token: string = key) => {
    const message = await rpc('tools/call', { name, arguments: args }, token);
    expect(message.error, JSON.stringify(message.error)).toBeUndefined();
    return message.result as CallResult;
  };
  const answer = async <T = Record<string, unknown>>(
    name: string,
    args: Record<string, unknown> = {},
  ): Promise<T> => {
    const result = await call(name, args);
    expect(result.isError, result.content[0]?.text).toBeUndefined();
    expect(result.content).toHaveLength(1);
    expect(JSON.parse(result.content[0]!.text)).toEqual(result.structuredContent);
    const tool = TOOLS.find((t) => t.name === name)!;
    expect(tool.output.parse(result.structuredContent)).toEqual(result.structuredContent);
    answers.push(result.structuredContent);
    return result.structuredContent as T;
  };
  const failure = async (name: string, args: Record<string, unknown>) => {
    const result = await call(name, args);
    expect(result.isError).toBe(true);
    expect(result.structuredContent).toBeUndefined();
    return JSON.parse(result.content[0]!.text) as { code: string; message: string };
  };
  const createKey = async (body: Record<string, unknown> = {}, headers = OWNER) => {
    const response = await ctx.app.inject({
      method: 'POST',
      url: '/api/access/keys',
      headers,
      payload: { name: 'mcp test', scopes: ['home:read'], expiresIn: 'never', ...body },
    });
    expect(response.statusCode, response.body).toBe(201);
    return response.json() as { key: string; grant: { id: string } };
  };
  const grantWith = async (scopes: string[], resource = RESOURCE) => {
    const token = `mhk_${randomUUID()}`;
    const grant = randomUUID();
    await ctx.database.db.insert(grants).values({
      id: grant,
      kind: 'key',
      name: `scopes: ${scopes.join(' ') || 'none'}`,
      grantedBy: 'the-owner',
      grantedAs: 'owner',
      scopes: scopes as ScopeName[],
      resource,
    });
    await ctx.database.db
      .insert(tokens)
      .values({ hash: hashToken(token), grantId: grant, kind: 'key' });
    return token;
  };
  const rowCounts = async () => {
    const counted = await rowsOf(
      ctx.database.db,
      sql`
      select 'homes' as name, count(*)::int as n from public.homes
      union all select 'placements', count(*)::int from userdata.placements
      union all select 'overrides', count(*)::int from userdata.opening_overrides
      union all select 'history', count(*)::int from userdata.history
      union all select 'notes', count(*)::int from userdata.notes
      union all select 'settings', count(*)::int from userdata.home_settings
      union all select 'photos', count(*)::int from media.photos
      union all select 'grants', count(*)::int from access.grants
      union all select 'tokens', count(*)::int from access.tokens
      union all select 'clients', count(*)::int from access.clients
      order by 1`,
      z.object({ name: z.string(), n: z.number() }),
    );
    return counted;
  };

  beforeAll(async () => {
    clock = new Date('2026-12-01T10:00:00.000Z');
    ctx = await createTestApp(
      {
        MCP_ENABLED: 'true',
        PUBLIC_ORIGIN: ORIGIN,
        ENVIRONMENT_NAME: 'staging',
        APP_COMMIT: 'abc1234',
      },
      {
        now: () => clock,
        tools: [...TOOLS, secretTool, brokenTool],
        toolFailed: (tool, error) => failures.push({ tool, error }),
      },
    );
    await runRelease(
      ctx.database,
      {
        resetPublic: false,
        allowDatabaseReset: false,
        homeFiles: undefined,
        purgeHomes: [],
        userdataTrashRetentionDays: 30,
      },
      { info: () => {}, warn: () => {} },
    );
    const created = await createKey();
    key = created.key;
    grantId = created.grant.id;
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  describe('authentication', () => {
    it('answers 401 with the protected-resource metadata when there is no token', async () => {
      const response = await send('POST', {
        body: { jsonrpc: '2.0', id: 1, method: 'tools/list' },
      });
      expect(response.statusCode).toBe(401);
      expect(response.headers['www-authenticate']).toBe(
        `Bearer resource_metadata="${ORIGIN}/.well-known/oauth-protected-resource"`,
      );
      expect(response.headers['access-control-allow-origin']).toBe('*');
    });

    it('answers 401 to an unknown token, a refresh token and another scheme', async () => {
      const attempts: Record<string, string>[] = [
        { authorization: 'Bearer mhk_unknown' },
        { authorization: 'Bearer mhr_refresh' },
        { authorization: `Basic ${Buffer.from(`user:${key}`).toString('base64')}` },
        { authorization: key },
        { cookie: `token=${key}` },
      ];
      for (const headers of attempts) {
        const response = await send('POST', {
          headers,
          body: { jsonrpc: '2.0', id: 1, method: 'tools/list' },
        });
        expect(response.statusCode, JSON.stringify(headers)).toBe(401);
        expect(response.headers['www-authenticate']).toContain('resource_metadata=');
      }
    });

    it('ignores every identity header: only its own bearer token counts', async () => {
      const forged = { 'x-authentik-username': 'forged-admin', 'x-my-home-actor': 'agent' };
      const without = await send('POST', {
        headers: forged,
        body: { jsonrpc: '2.0', id: 1, method: 'tools/list' },
      });
      expect(without.statusCode).toBe(401);
      const withToken = await send('POST', {
        token: key,
        headers: forged,
        body: {
          jsonrpc: '2.0',
          id: 2,
          method: 'tools/call',
          params: { name: 'whoami', arguments: {} },
        },
      });
      expect(withToken.json().result.structuredContent).toMatchObject({
        username: 'the-owner',
        actor: 'owner',
      });
    });

    it('refuses a token issued for another resource', async () => {
      const other = await grantWith(['home:read'], 'https://home.other/api/mcp');
      const response = await send('POST', {
        token: other,
        body: { jsonrpc: '2.0', id: 1, method: 'tools/list' },
      });
      expect(response.statusCode).toBe(401);
      expect(response.headers['www-authenticate']).toContain('error="invalid_token"');
    });

    it('refuses an expired key, and a revoked one from the next call on', async () => {
      const short = await createKey({ expiresIn: '1h' });
      expect((await rpc('tools/list', {}, short.key)).result).toBeDefined();
      clock = new Date(clock.getTime() + 60 * 60 * 1000);
      expect(
        (
          await send('POST', {
            token: short.key,
            body: { jsonrpc: '2.0', id: 1, method: 'tools/list' },
          })
        ).statusCode,
      ).toBe(401);

      const revoked = await createKey();
      expect((await rpc('tools/list', {}, revoked.key)).result).toBeDefined();
      await ctx.app.inject({
        method: 'POST',
        url: `/api/access/grants/${revoked.grant.id}/revoke`,
        headers: OWNER,
      });
      expect(
        (
          await send('POST', {
            token: revoked.key,
            body: { jsonrpc: '2.0', id: 1, method: 'tools/list' },
          })
        ).statusCode,
      ).toBe(401);
    });
  });

  describe('every method on /api/mcp', () => {
    it('answers the CORS preflight without a token', async () => {
      const response = await send('OPTIONS', {
        headers: { origin: 'https://inspector.test', 'access-control-request-method': 'POST' },
      });
      expect(response.statusCode).toBe(204);
      expect(response.headers['access-control-allow-origin']).toBe('*');
      expect(response.headers['access-control-allow-methods']).toBe('POST, OPTIONS');
      expect(response.headers['access-control-allow-headers']).toBe(
        'Authorization, Content-Type, Mcp-Protocol-Version, Mcp-Session-Id',
      );
      expect(response.headers['access-control-allow-credentials']).toBeUndefined();
    });

    it.each(['GET', 'DELETE', 'PUT', 'PATCH', 'HEAD'] as const)(
      'answers %s with 401 without a token and 405 with one',
      async (method) => {
        const without = await send(method);
        expect(without.statusCode).toBe(401);
        expect(without.headers['www-authenticate']).toContain('resource_metadata=');
        const withToken = await send(method, { token: key });
        expect(withToken.statusCode).toBe(405);
        expect(withToken.headers.allow).toBe('POST, OPTIONS');
        expect(withToken.headers.location).toBeUndefined();
      },
    );
  });

  describe('the protocol', () => {
    it('initializes: the server, its version, its instructions and that it has tools', async () => {
      const { result } = await rpc('initialize', {
        protocolVersion: LATEST_PROTOCOL_VERSION,
        capabilities: {},
        clientInfo: { name: 'test', version: '1' },
      });
      expect(result).toEqual({
        protocolVersion: LATEST_PROTOCOL_VERSION,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'my-home', title: 'my-home (staging)', version: 'abc1234' },
        instructions: INSTRUCTIONS,
      });
      expect(INSTRUCTIONS.split('\n')).toHaveLength(1);
    });

    it('is stateless: no session id, a notification is accepted, and calls need no initialize', async () => {
      const notified = await send('POST', {
        token: key,
        body: { jsonrpc: '2.0', method: 'notifications/initialized' },
      });
      expect(notified.statusCode).toBe(202);
      expect(notified.headers['mcp-session-id']).toBeUndefined();
      const listed = await send('POST', {
        token: key,
        body: { jsonrpc: '2.0', id: 7, method: 'tools/list' },
      });
      expect(listed.statusCode).toBe(200);
      expect(listed.headers['mcp-session-id']).toBeUndefined();
      expect(listed.headers['content-type']).toContain('application/json');
    });

    it('answers a JSON-RPC error to an unknown method, an unknown tool and what is no message', async () => {
      expect((await rpc('resources/list')).error?.code).toBe(-32601);
      expect((await rpc('prompts/list')).error?.code).toBe(-32601);
      const unknown = await rpc('tools/call', { name: 'delete_home', arguments: {} });
      expect(unknown.error).toMatchObject({ code: -32602 });
      expect(unknown.error!.message).toContain('Unknown tool: delete_home');
      const invalid = await send('POST', { token: key, body: { hello: 'world' } });
      expect(invalid.statusCode).toBe(400);
      const version = await send('POST', {
        token: key,
        headers: { 'mcp-protocol-version': '1999-01-01' },
        body: { jsonrpc: '2.0', id: 1, method: 'tools/list' },
      });
      expect(version.statusCode).toBe(400);
    });

    it('answers an unexpected failure of a tool as "Internal error", and tells the log, not the client', async () => {
      const allowed = await grantWith(['secret:read']);
      for (const how of ['throws', 'answers-wrong']) {
        failures.length = 0;
        const response = await send('POST', {
          token: allowed,
          body: {
            jsonrpc: '2.0',
            id: 5,
            method: 'tools/call',
            params: { name: 'break_things', arguments: { how } },
          },
        });
        expect(response.statusCode).toBe(200);
        const answered = response.json() as {
          id: number;
          error: { code: number; message: string };
        };
        expect(answered.id).toBe(5);
        expect(answered.error.code).toBe(-32603);
        expect(answered.error.message).toMatch(/^(MCP error -32603: )?Internal error$/);
        expect(response.body).not.toMatch(/secret|Failed query|boolean|fine/);
        expect(failures).toHaveLength(1);
        expect(failures[0]!.tool).toBe('break_things');
        expect(failures[0]!.error).toBeInstanceOf(Error);
      }
      failures.length = 0;
      await rpc('tools/call', { name: 'delete_home', arguments: {} });
      await call('get_room', { roomId: 'no-such-room' });
      expect(failures).toEqual([]);
    });

    it('takes 20 messages in one request at most', async () => {
      const message = (n: number) => ({ jsonrpc: '2.0', id: n, method: 'tools/list' });
      const many = await send('POST', {
        token: key,
        body: Array.from({ length: 21 }, (_, n) => message(n + 1)),
      });
      expect(many.statusCode).toBe(400);
      expect(many.json().message).toBe('A request holds 20 messages at most');
    });

    it('works with the official client: connect, list and call', async () => {
      const fetchApp: typeof fetch = async (input, init) => {
        const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
        const headers = Object.fromEntries(new Headers(init?.headers).entries());
        const response = await ctx.app.inject({
          method: (init?.method ?? 'GET') as 'GET' | 'POST' | 'DELETE',
          url: `${url.pathname}${url.search}`,
          headers,
          ...(typeof init?.body === 'string' ? { payload: init.body } : {}),
        });
        const empty = response.statusCode === 202 || response.statusCode === 204;
        return new Response(empty ? null : response.body, {
          status: response.statusCode,
          headers: Object.entries(response.headers).flatMap(([name, value]) =>
            value === undefined ? [] : [[name, String(value)] as [string, string]],
          ),
        });
      };
      const client = new Client({ name: 'official-client', version: '1.0.0' });
      await client.connect(
        new StreamableHTTPClientTransport(new URL(RESOURCE), {
          fetch: fetchApp,
          requestInit: { headers: { authorization: `Bearer ${key}` } },
        }),
      );
      try {
        expect(client.getServerVersion()).toMatchObject({ name: 'my-home', version: 'abc1234' });
        expect(client.getInstructions()).toBe(INSTRUCTIONS);
        const listed = await client.listTools();
        expect(listed.tools.map((t) => t.name)).toEqual(TOOLS.map((t) => t.name));
        const home = await client.callTool({ name: 'get_home', arguments: {} });
        expect(home.isError).toBeFalsy();
        expect(home.structuredContent).toMatchObject({ id: 'home', counts: { rooms: 10 } });
        const missing = await client.callTool({
          name: 'get_room',
          arguments: { roomId: 'nowhere' },
        });
        expect(missing.isError).toBe(true);
      } finally {
        await client.close();
      }
    });
  });

  describe('tools/list and scopes', () => {
    const golden = (tools: ToolDescriptor[]) =>
      `${JSON.stringify(
        tools.map((tool) => ({ ...tool, scope: TOOLS.find((t) => t.name === tool.name)!.scope })),
        null,
        2,
      )}\n`;

    it('lists the nine tools of home:read as the contract (the golden file)', async () => {
      const { result } = await rpc('tools/list');
      const { tools } = result as { tools: ToolDescriptor[] };
      expect(tools.map((t) => t.name)).toEqual([
        'whoami',
        'get_home',
        'list_rooms',
        'get_room',
        'list_openings',
        'list_furniture',
        'list_catalog_types',
        'get_catalog_type',
        'search',
      ]);
      await expect(golden(tools)).toMatchFileSnapshot('./__golden__/mcp-tools.json');
      expect(JSON.stringify(tools)).not.toContain('read_secret');
      for (const tool of tools) {
        expect(tool.inputSchema).toMatchObject({ type: 'object', additionalProperties: false });
        expect(tool.outputSchema).toMatchObject({ type: 'object', additionalProperties: false });
        expect(tool.annotations).toEqual({
          title: tool.title,
          readOnlyHint: true,
          idempotentHint: true,
          openWorldHint: false,
        });
        expect(JSON.stringify(tool)).not.toContain('$ref');
      }
    });

    it('lists and calls whoami for every scope set, and nothing a token has no scope for', async () => {
      const none = await grantWith([]);
      const { result } = await rpc('tools/list', {}, none);
      expect((result as { tools: ToolDescriptor[] }).tools.map((t) => t.name)).toEqual(['whoami']);
      const who = await call('whoami', {}, none);
      expect(who.structuredContent).toMatchObject({ username: 'the-owner', scopes: [] });
      const full = await call('whoami', {}, key);
      expect(full.structuredContent).toMatchObject({ scopes: ['home:read'] });
    });

    it('answers 403 insufficient_scope for a tool whose scope the token lacks', async () => {
      const response = await send('POST', {
        token: key,
        body: {
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/call',
          params: { name: 'read_secret', arguments: {} },
        },
      });
      expect(response.statusCode).toBe(403);
      expect(response.headers['www-authenticate']).toBe(
        `Bearer error="insufficient_scope", scope="secret:read", resource_metadata="${ORIGIN}/.well-known/oauth-protected-resource"`,
      );
      expect(response.body).not.toContain('never answered');
      const none = await grantWith([]);
      const home = await send('POST', {
        token: none,
        body: {
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/call',
          params: { name: 'get_home', arguments: {} },
        },
      });
      expect(home.statusCode).toBe(403);
      expect(home.headers['www-authenticate']).toContain('scope="home:read"');
    });

    it('checks the scope again in the registry, the one place every call passes', async () => {
      const registry = createRegistry([...TOOLS, secretTool]);
      const caller = {
        grantId: 'g',
        grantKind: 'key' as const,
        name: 'n',
        username: null,
        actor: 'owner' as const,
        scopes: [] as ScopeName[],
        expiresAt: null,
      };
      const context = {
        reader: {} as never,
        caller,
        environment: { environmentName: 'staging' as const, commit: null },
      };
      await expect(registry.call('get_home', {}, context)).rejects.toThrow(
        /needs the scope home:read/,
      );
      await expect(registry.call('read_secret', {}, context)).rejects.toThrow(/secret:read/);
      await expect(registry.call('whoami', {}, context)).resolves.toMatchObject({
        structuredContent: { scopes: [] },
      });
    });

    it('has whoami as the only tool without a scope, and names and descriptions by the conventions', () => {
      expect(TOOLS.filter((t) => t.scope === null).map((t) => t.name)).toEqual(['whoami']);
      expect(TOOLS).toHaveLength(9);
      for (const tool of TOOLS) {
        expect(tool.name).toMatch(/^[a-z]+(_[a-z]+)*$/);
        expect(tool.description.split(/(?<=\.)\s+/).length).toBeLessThanOrEqual(2);
        expect(tool.title.length).toBeGreaterThan(0);
      }
      const twice = () => createRegistry([TOOLS[0]!, TOOLS[0]!]);
      expect(twice).toThrow(/defined twice/);
      const badName = () => createRegistry([{ ...TOOLS[0]!, name: 'WhoAmI' }]);
      expect(badName).toThrow(/snake_case/);
    });
  });

  describe('the tools on the real home and its seed', () => {
    it('whoami: who granted, what, where and until when ("Is my-home connected?")', async () => {
      expect(await answer('whoami')).toEqual({
        username: 'the-owner',
        actor: 'owner',
        access: { kind: 'key', name: 'mcp test' },
        scopes: ['home:read'],
        environment: 'staging',
        commit: 'abc1234',
        expiresAt: null,
      });
    });

    it('get_home: "How big is the apartment?"', async () => {
      const home = await answer<{
        apartments: { id: string; floorArea: number }[];
        counts: Record<string, number>;
      }>('get_home');
      expect(home.counts).toEqual({ rooms: 10, openings: 27, furniture: seed.placements.length });
      expect(home.apartments.find((a) => a.id === 'apt-souterrain')!.floorArea).toBe(115.54);
      expect(await answer('get_home', { homeId: 'home' })).toEqual(home);
    });

    it('list_rooms: "Which is the largest room?"', async () => {
      const rooms = await answer<{ items: { name: string; floorArea: number }[]; total: number }>(
        'list_rooms',
        { apartmentId: 'apt-souterrain' },
      );
      expect(rooms.total).toBe(8);
      const largest = [...rooms.items].sort((a, b) => b.floorArea - a.floorArea)[0];
      expect(largest).toMatchObject({ name: 'Living room', floorArea: 29.54 });
    });

    it('get_room: "What is in the kitchen?" and "How long is the kitchen\'s longest wall?"', async () => {
      const kitchen = await answer<{
        walls: { id: string; length: number }[];
        furniture: { id: string }[];
      }>('get_room', { roomId: KITCHEN });
      expect(kitchen.furniture.map((f) => f.id)).toContain(FRIDGE);
      expect(Math.max(...kitchen.walls.map((w) => w.length))).toBe(3.5);
    });

    it('list_openings: "How wide is the bedroom door?"', async () => {
      const openings = await answer<{ items: { id: string; width: number }[]; total: number }>(
        'list_openings',
        { roomId: 'souterrain-bed-room', kind: 'door' },
      );
      expect(openings.items).toMatchObject([
        { id: 'door-souterrain-corridor-bed-room', width: 0.82 },
      ]);
      expect((await answer<{ total: number }>('list_openings')).total).toBe(27);
    });

    it('list_furniture: "Where is the fridge?"', async () => {
      const found = await answer<{ items: Record<string, unknown>[] }>('list_furniture', {
        query: 'fridge',
      });
      expect(found.items).toMatchObject([
        { id: FRIDGE, roomId: KITCHEN, position: { x: 12.62, z: -8.5 }, rotation: -90 },
      ]);
      const lights = await answer<{ total: number }>('list_furniture', {
        typeId: 'fixture.downlight',
      });
      expect(lights.total).toBe(
        seed.placements.filter((p) => p.typeId === 'fixture.downlight').length,
      );
    });

    it('list_catalog_types and get_catalog_type: "What sizes can a wardrobe have?"', async () => {
      const types = await answer<{ total: number }>('list_catalog_types', { limit: 200 });
      expect(types.total).toBe(catalog.types.length);
      const wardrobe = await answer<{
        parameters: { key: string; min: number | null; max: number | null }[];
      }>('get_catalog_type', { typeId: 'furniture.wardrobe' });
      expect(wardrobe.parameters.find((p) => p.key === 'width')).toMatchObject({
        min: 0.5,
        max: 3,
      });
      expect(wardrobe.parameters.find((p) => p.key === 'height')).toMatchObject({
        min: 1.6,
        max: 2.6,
      });
    });

    it('search: finds by a word across kinds', async () => {
      const found = await answer<{ items: { kind: string; id: string }[] }>('search', {
        query: 'fridge',
      });
      expect(found.items.map((m) => [m.kind, m.id])).toEqual([
        ['furniture', FRIDGE],
        ['catalog-type', 'appliance.fridge-freezer'],
      ]);
      await answer('search', { query: 'door', kinds: ['opening', 'room'] });
    });

    it('pages with limit and cursor to the end', async () => {
      const seen: string[] = [];
      let cursor: string | undefined;
      do {
        const page = await answer<{
          items: { id: string }[];
          total: number;
          nextCursor: string | null;
        }>('list_furniture', { limit: 40, ...(cursor === undefined ? {} : { cursor }) });
        expect(page.items.length).toBeLessThanOrEqual(40);
        seen.push(...page.items.map((f) => f.id));
        cursor = page.nextCursor ?? undefined;
      } while (cursor !== undefined);
      expect(new Set(seen).size).toBe(seed.placements.length);
    });

    it('answers an unknown id as not-found, in one sentence', async () => {
      for (const [name, args] of [
        ['get_home', { homeId: 'no-such-home' }],
        ['get_room', { roomId: 'no-such-room' }],
        ['list_rooms', { levelId: 'no-such-level' }],
        ['list_openings', { roomId: 'no-such-room' }],
        ['list_furniture', { levelId: 'no-such-level' }],
        ['get_catalog_type', { typeId: 'furniture.no-such-type' }],
      ] as const) {
        const error = await failure(name, args);
        expect(error.code, name).toBe('not-found');
        expect(error.message).toMatch(
          /"no-such-[a-z-]+" not found$|"furniture\.no-such-type" not found$/,
        );
      }
    });

    it('answers invalid arguments and an invalid cursor as invalid', async () => {
      for (const [name, args] of [
        ['get_room', {}],
        ['get_room', { roomId: KITCHEN, extra: true }],
        ['list_openings', { kind: 'gate' }],
        ['list_rooms', { limit: 0 }],
        ['list_rooms', { limit: 201 }],
        ['list_furniture', { cursor: 'nonsense' }],
        ['search', {}],
        ['search', { query: '   ' }],
        ['search', { query: 'x', kinds: ['photo'] }],
        ['whoami', { verbose: true }],
      ] as const) {
        const error = await failure(name, args);
        expect(error.code, `${name} ${JSON.stringify(args)}`).toBe('invalid');
        expect(error.message.length).toBeGreaterThan(0);
      }
    });
  });

  describe('privacy and read-only', () => {
    it("never answers a forbidden key, a username but the caller's own, or a link", async () => {
      const everything: unknown[] = [
        await answer('whoami'),
        await answer('get_home'),
        await answer('list_openings', { limit: 200 }),
        await answer('list_furniture', { limit: 200 }),
        await answer('list_catalog_types', { limit: 200 }),
        await answer('search', { query: 'a', limit: 200 }),
      ];
      const rooms = await answer<{ items: { id: string }[] }>('list_rooms', { limit: 200 });
      everything.push(rooms);
      for (const room of rooms.items)
        everything.push(await answer('get_room', { roomId: room.id }));
      for (const type of catalog.types) {
        everything.push(await answer('get_catalog_type', { typeId: type.id }));
      }
      everything.push(...answers);
      const keys = keysOf(everything);
      expect(FORBIDDEN.filter((forbidden) => keys.has(forbidden))).toEqual([]);
      expect(
        [...keys].filter((k) => /bearing|declination|sensor|photo|thumbnail|url/i.test(k)),
      ).toEqual([]);
      const text = JSON.stringify(everything);
      expect(text).not.toMatch(/https?:\/\//);
      expect(text).not.toContain('nntin-bot');
    });

    it('leaves every row count as it was, whatever tool is called', async () => {
      const before = await rowCounts();
      await answer('whoami');
      await answer('get_home');
      await answer('list_rooms');
      await answer('get_room', { roomId: KITCHEN });
      await answer('list_openings');
      await answer('list_furniture');
      await answer('list_catalog_types');
      await answer('get_catalog_type', { typeId: 'furniture.bed' });
      await answer('search', { query: 'window' });
      await failure('get_room', { roomId: 'no-such-room' });
      expect(await rowCounts()).toEqual(before);
    });

    it('records per call only the last access and the last tool, at most once a minute', async () => {
      const row = async () =>
        (await ctx.database.db.select().from(grants)).find((g) => g.id === grantId)!;
      clock = new Date(clock.getTime() + 61_000);
      await answer('get_home');
      const first = await row();
      expect(first.lastAccessAt?.toISOString()).toBe(clock.toISOString());
      expect(first.lastTool).toBe('get_home');
      clock = new Date(clock.getTime() + 30_000);
      await answer('get_room', { roomId: KITCHEN });
      expect(await row()).toEqual(first);
      clock = new Date(clock.getTime() + 31_000);
      await rpc('tools/list');
      const listed = await row();
      expect(listed.lastAccessAt?.toISOString()).toBe(clock.toISOString());
      expect(listed.lastTool).toBe('get_home');
      expect(JSON.stringify(listed)).not.toContain(KITCHEN);
      clock = new Date(clock.getTime() + 61_000);
      await rpc('tools/call', { name: 'x'.repeat(500), arguments: {} });
      const after = await row();
      expect(after.lastAccessAt?.toISOString()).toBe(clock.toISOString());
      expect(after.lastTool).toBe('get_home');
    });
  });
});

describe('the MCP endpoint, switched off', () => {
  it('does not exist', async () => {
    const ctx = await createTestApp({ MCP_ENABLED: 'false' });
    try {
      for (const method of ['GET', 'POST', 'DELETE', 'OPTIONS'] as const) {
        const response = await ctx.app.inject({
          method,
          url: '/api/mcp',
          headers: { authorization: 'Bearer mhk_anything' },
        });
        expect(response.statusCode, method).toBe(404);
      }
    } finally {
      await ctx.app.close();
    }
  });
});
