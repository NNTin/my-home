import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { catalog } from '@my-home/shared';
import { VIEWER_CONTRACT, ViewerScene } from '@my-home/shared/viewer';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadConfig } from '../src/core/config';
import { runRelease } from '../src/db/release';
import { createRegistry, type ToolDescriptor } from '../src/mcp/registry';
import { APP_INSTRUCTIONS, INSTRUCTIONS } from '../src/mcp/server';
import { APP_TOOLS, TOOLS } from '../src/mcp/tools';
import { isViewerUri, readViewer, VIEWER_MIME_TYPE, VIEWER_URI } from '../src/mcp/viewer';
import { ShownHome } from '../src/read/shapes';
import { createTestApp } from './helpers';

const ORIGIN = 'https://home.test';
const OWNER = { 'x-authentik-username': 'the-owner' };
const KITCHEN = 'souterrain-kitchen';
const VIEWER =
  '<!doctype html><html><head><title>my-home viewer</title></head><body></body></html>';
const NEVER = [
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
  'photos',
  'northBearing',
  'terrain',
  'outdoorAreas',
  'outbuildings',
  'fences',
  'source',
  'note',
  'textureImageId',
];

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

type TestApp = Awaited<ReturnType<typeof createTestApp>>;

const release = (ctx: TestApp) =>
  runRelease(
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

async function keyOf(ctx: TestApp) {
  const response = await ctx.app.inject({
    method: 'POST',
    url: '/api/access/keys',
    headers: OWNER,
    payload: { name: 'mcp app test', scopes: ['home:read'], expiresIn: 'never' },
  });
  expect(response.statusCode, response.body).toBe(201);
  return (response.json() as { key: string }).key;
}

function speaker(ctx: () => TestApp, key: () => string) {
  let id = 0;
  const post = (body: unknown, token: string | null = key()) =>
    ctx().app.inject({
      method: 'POST',
      url: '/api/mcp',
      headers: {
        ...(token === null ? {} : { authorization: `Bearer ${token}` }),
        'content-type': 'application/json',
      },
      payload: body as object,
    });
  const rpc = async (method: string, params: unknown = {}) => {
    const response = await post({ jsonrpc: '2.0', id: ++id, method, params });
    expect(response.statusCode, response.body).toBe(200);
    return response.json() as {
      result?: unknown;
      error?: { code: number; message: string; data?: unknown };
    };
  };
  const call = async (name: string, args: Record<string, unknown> = {}, meta?: unknown) => {
    const message = await rpc('tools/call', {
      name,
      arguments: args,
      ...(meta === undefined ? {} : { _meta: meta }),
    });
    expect(message.error, JSON.stringify(message.error)).toBeUndefined();
    return message.result as CallResult;
  };
  return { post, rpc, call };
}

describe('the MCP App on the endpoint (MCP_APP_ENABLED with a viewer)', () => {
  let ctx: TestApp;
  let key: string;
  const logged: string[] = [];
  const { post, rpc, call } = speaker(
    () => ctx,
    () => key,
  );
  const answer = async <T>(name: string, args: Record<string, unknown> = {}) => {
    const result = await call(name, args);
    expect(result.isError, result.content[0]?.text).toBeUndefined();
    expect(JSON.parse(result.content[0]!.text)).toEqual(result.structuredContent);
    return result.structuredContent as T;
  };
  const failure = async (name: string, args: Record<string, unknown>) => {
    const result = await call(name, args);
    expect(result.isError).toBe(true);
    return JSON.parse(result.content[0]!.text) as { code: string; message: string };
  };

  beforeAll(async () => {
    ctx = await createTestApp(
      {
        MCP_ENABLED: 'true',
        MCP_APP_ENABLED: 'true',
        PUBLIC_ORIGIN: ORIGIN,
        ENVIRONMENT_NAME: 'staging',
        APP_COMMIT: 'abc1234',
      },
      { viewer: () => VIEWER },
      { write: (line) => void logged.push(line) },
    );
    await release(ctx);
    key = await keyOf(ctx);
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  it('states the resources and the UI extension, and says in its instructions what show_home does', async () => {
    const { result } = await rpc('initialize', {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'test', version: '1' },
    });
    expect(result).toMatchObject({
      capabilities: {
        tools: { listChanged: false },
        resources: { listChanged: false },
        extensions: { 'io.modelcontextprotocol/ui': {} },
      },
      instructions: INSTRUCTIONS + APP_INSTRUCTIONS,
    });
    expect(APP_INSTRUCTIONS).toContain('show_home');
  });

  it('lists the two tools of the app after the nine, as the contract (the golden file)', async () => {
    const { result } = await rpc('tools/list');
    const { tools } = result as { tools: ToolDescriptor[] };
    expect(tools.map((t) => t.name)).toEqual([
      ...TOOLS.map((t) => t.name),
      'show_home',
      'get_viewer_scene',
    ]);
    const app = tools.slice(TOOLS.length);
    await expect(
      `${JSON.stringify(
        app.map((tool) => ({ ...tool, scope: APP_TOOLS.find((t) => t.name === tool.name)!.scope })),
        null,
        2,
      )}\n`,
    ).toMatchFileSnapshot('./__golden__/mcp-app-tools.json');
    expect(app[0]!._meta).toEqual({ ui: { resourceUri: VIEWER_URI } });
    expect(app[1]!._meta).toEqual({ ui: { visibility: ['app'] } });
    for (const tool of tools.slice(0, TOOLS.length)) expect(tool._meta).toBeUndefined();
  });

  it('lets only show_home name a resource, and only get_viewer_scene be for the app alone', () => {
    const all = [...TOOLS, ...APP_TOOLS];
    expect(all.filter((t) => t.ui?.resourceUri !== undefined).map((t) => t.name)).toEqual([
      'show_home',
    ]);
    expect(all.filter((t) => t.ui?.visibility !== undefined).map((t) => t.name)).toEqual([
      'get_viewer_scene',
    ]);
    expect(APP_TOOLS.map((t) => t.scope)).toEqual(['home:read', 'home:read']);
    expect(() => createRegistry(all)).not.toThrow();
  });

  it('lists the viewer as its one resource (the golden file), and no template', async () => {
    const { result } = await rpc('resources/list');
    await expect(`${JSON.stringify(result, null, 2)}\n`).toMatchFileSnapshot(
      './__golden__/mcp-resources.json',
    );
    expect((await rpc('resources/templates/list')).result).toEqual({ resourceTemplates: [] });
  });

  it('reads the viewer: the HTML, its type and a policy that declares nothing', async () => {
    const { result } = await rpc('resources/read', { uri: VIEWER_URI });
    expect(result).toEqual({
      contents: [
        {
          uri: VIEWER_URI,
          mimeType: VIEWER_MIME_TYPE,
          text: VIEWER,
          _meta: { ui: { csp: {}, prefersBorder: true } },
        },
      ],
    });
    expect(VIEWER_MIME_TYPE).toBe('text/html;profile=mcp-app');
    const later = await rpc('resources/read', { uri: 'ui://my-home/viewer/v2.html' });
    expect(later.result).toMatchObject({
      contents: [{ uri: 'ui://my-home/viewer/v2.html', text: VIEWER }],
    });
  });

  it('answers "resource not found" for another address, and 401 without a token', async () => {
    for (const uri of [
      'ui://my-home/viewer/v1.html?x=1',
      'ui://my-home/other.html',
      'ui://another/viewer/v1.html',
      'file:///etc/passwd',
      'my-home://rooms/souterrain-kitchen',
    ]) {
      expect(isViewerUri(uri), uri).toBe(false);
      const { result, error } = await rpc('resources/read', { uri });
      expect(result, uri).toBeUndefined();
      expect(error, uri).toMatchObject({
        code: -32002,
        message: expect.stringContaining('not found'),
      });
    }
    const response = await post(
      { jsonrpc: '2.0', id: 1, method: 'resources/read', params: { uri: VIEWER_URI } },
      null,
    );
    expect(response.statusCode).toBe(401);
    expect(response.body).not.toContain('my-home viewer');
  });

  it('show_home: the whole apartment, with the rooms and their ids', async () => {
    const shown = await answer<ShownHome>('show_home');
    expect(ShownHome.parse(shown)).toEqual(shown);
    expect(shown).toMatchObject({
      home: { id: 'home' },
      level: { id: 'souterrain', name: 'Souterrain' },
      apartment: { id: 'apt-souterrain', name: 'Souterrain apartment' },
      focus: null,
      message: 'The viewer shows the Souterrain apartment.',
    });
    expect(shown.rooms).toHaveLength(8);
    expect(shown.rooms.find((r) => r.id === KITCHEN)).toEqual({
      id: KITCHEN,
      name: 'Kitchen',
      floorArea: 11.22,
    });
    expect(JSON.stringify(shown).length).toBeLessThan(4000);
  });

  it('show_home: a room ("show me the kitchen")', async () => {
    const shown = await answer<ShownHome>('show_home', { roomId: KITCHEN });
    expect(shown.focus).toEqual({ id: KITCHEN, name: 'Kitchen' });
    expect(shown.message).toBe('The viewer shows the Kitchen.');
    expect(await answer('show_home', { homeId: 'home', roomId: KITCHEN })).toEqual(shown);
  });

  it('show_home: an unknown room is not-found, a room not modelled inside and a name are invalid', async () => {
    expect(await failure('show_home', { roomId: 'no-such-room' })).toMatchObject({
      code: 'not-found',
      message: 'Room "no-such-room" not found',
    });
    expect(await failure('show_home', { roomId: 'ground-floor-interior' })).toEqual({
      code: 'invalid',
      message:
        'Room "ground-floor-interior" is not modelled inside: the viewer shows the Souterrain only',
    });
    expect((await failure('show_home', { roomId: 'Kitchen' })).code).toBe('not-found');
    expect((await failure('show_home', { room: 'Kitchen' })).code).toBe('invalid');
    expect((await failure('show_home', { homeId: 'no-such-home' })).code).toBe('not-found');
  });

  it('get_viewer_scene: the scene of the level modelled inside, valid against its contract', async () => {
    const scene = await answer<ViewerScene>('get_viewer_scene');
    expect(ViewerScene.parse(scene)).toEqual(scene);
    expect(scene.contract).toBe(VIEWER_CONTRACT);
    expect(scene.home.level.id).toBe('souterrain');
    expect(scene.home.rooms).toHaveLength(8);
    expect(scene.placements.length).toBeGreaterThan(20);
    expect(scene.placements.filter((p) => catalog.get(p.typeId)?.kind === 'outdoor')).toEqual([]);
    expect((await failure('get_viewer_scene', { homeId: 'no-such-home' })).code).toBe('not-found');
    expect((await failure('get_viewer_scene', { roomId: KITCHEN })).code).toBe('invalid');
  });

  it('never answers a forbidden key or a link, in either tool or in the resource list', async () => {
    const everything = [
      await answer('show_home'),
      await answer('show_home', { roomId: KITCHEN }),
      await answer('get_viewer_scene'),
      (await rpc('resources/list')).result,
      (await rpc('tools/list')).result,
    ];
    const keys = keysOf(everything.slice(0, 4));
    expect(NEVER.filter((key) => keys.has(key))).toEqual([]);
    expect(
      [...keys].filter((k) => /bearing|declination|sensor|photo|thumbnail|url/i.test(k)),
    ).toEqual([]);
    expect(JSON.stringify(everything)).not.toMatch(/https?:\/\//);
    expect(JSON.stringify(everything)).not.toContain('the-owner');
  });

  it("leaves no trace of a client's hints: not in the answer, the grant or the rows", async () => {
    const counts = async () =>
      (
        (await ctx.database.db.execute(sql`
          select 'grants' as name, count(*)::int as n from access.grants
          union all select 'tokens', count(*)::int from access.tokens
          union all select 'events', count(*)::int from access.events
          union all select 'placements', count(*)::int from userdata.placements
          union all select 'history', count(*)::int from userdata.history
          union all select 'homes', count(*)::int from public.homes
          order by 1`)) as unknown as { rows: unknown[] }
      ).rows;
    const before = await counts();
    const plain = await call('show_home', { roomId: KITCHEN });
    const hinted = await call(
      'show_home',
      { roomId: KITCHEN },
      {
        'openai/userAgent': 'ChatGPT/1.2026.1 HINTED-AGENT',
        'openai/locale': 'xx-HINTED',
        'openai/userLocation': {
          city: 'HINTED-CITY',
          country: 'HC',
          latitude: 12.5,
          longitude: 7.5,
        },
        'openai/subject': 'HINTED-SUBJECT',
        'openai/session': 'HINTED-SESSION',
      },
    );
    expect(hinted).toEqual(plain);
    await call('get_viewer_scene', {}, { 'openai/userLocation': { city: 'HINTED-CITY' } });
    expect(await counts()).toEqual(before);
    const stored = JSON.stringify(
      (
        (await ctx.database.db.execute(
          sql`select * from access.grants union all select * from access.grants where false`,
        )) as unknown as { rows: unknown[] }
      ).rows,
    );
    expect(stored).not.toContain('HINTED');
    expect(logged.length).toBeGreaterThan(0);
    expect(logged.join('\n')).toContain('/api/mcp');
    expect(logged.join('\n')).not.toContain('HINTED');
  });

  it('works with the official client: the tool, its metadata, the resource and a call', async () => {
    const fetchApp: typeof fetch = async (input, init) => {
      const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
      const response = await ctx.app.inject({
        method: (init?.method ?? 'GET') as 'GET' | 'POST' | 'DELETE',
        url: `${url.pathname}${url.search}`,
        headers: Object.fromEntries(new Headers(init?.headers).entries()),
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
      new StreamableHTTPClientTransport(new URL(`${ORIGIN}/api/mcp`), {
        fetch: fetchApp,
        requestInit: { headers: { authorization: `Bearer ${key}` } },
      }),
    );
    try {
      expect(client.getServerCapabilities()).toMatchObject({ resources: { listChanged: false } });
      const { tools } = await client.listTools();
      const show = tools.find((t) => t.name === 'show_home')!;
      expect(show._meta).toEqual({ ui: { resourceUri: VIEWER_URI } });
      const { resources } = await client.listResources();
      expect(resources.map((r) => [r.uri, r.mimeType])).toEqual([[VIEWER_URI, VIEWER_MIME_TYPE]]);
      const named = (show._meta as { ui: { resourceUri: string } }).ui.resourceUri;
      const read = await client.readResource({ uri: named });
      expect(read.contents[0]).toMatchObject({ mimeType: VIEWER_MIME_TYPE, text: VIEWER });
      const shown = await client.callTool({ name: 'show_home', arguments: { roomId: KITCHEN } });
      expect(shown.structuredContent).toMatchObject({ focus: { id: KITCHEN } });
    } finally {
      await client.close();
    }
  });
});

describe('the MCP App switched off, or without its viewer', () => {
  const cases = [
    ['MCP_APP_ENABLED is false', { MCP_APP_ENABLED: 'false' }, () => VIEWER],
    ['the viewer is not built', { MCP_APP_ENABLED: 'true' }, () => undefined],
  ] as const;

  it.each(cases)('offers the nine tools and no resource when %s', async (_name, env, viewer) => {
    const ctx = await createTestApp(
      { MCP_ENABLED: 'true', PUBLIC_ORIGIN: ORIGIN, ENVIRONMENT_NAME: 'staging', ...env },
      { viewer },
    );
    try {
      await release(ctx);
      const key = await keyOf(ctx);
      const { rpc } = speaker(
        () => ctx,
        () => key,
      );
      const { tools } = (await rpc('tools/list')).result as { tools: ToolDescriptor[] };
      expect(tools.map((t) => t.name)).toEqual(TOOLS.map((t) => t.name));
      const initialized = (await rpc('initialize', {
        protocolVersion: '2025-06-18',
        capabilities: {},
        clientInfo: { name: 'test', version: '1' },
      })) as { result: { capabilities: Record<string, unknown>; instructions: string } };
      expect(initialized.result.capabilities).toEqual({ tools: { listChanged: false } });
      expect(initialized.result.instructions).toBe(INSTRUCTIONS);
      expect((await rpc('resources/list')).error).toMatchObject({ code: -32601 });
      expect((await rpc('resources/read', { uri: VIEWER_URI })).error).toMatchObject({
        code: -32601,
      });
      const called = await rpc('tools/call', { name: 'show_home', arguments: {} });
      expect(called.error).toMatchObject({ code: -32602 });
    } finally {
      await ctx.app.close();
    }
  });
});

describe('the setting and the file of the MCP App', () => {
  it('is on outside production unless said otherwise, and never without MCP', () => {
    expect(loadConfig({}).mcpAppEnabled).toBe(true);
    expect(loadConfig({ NODE_ENV: 'production' }).mcpAppEnabled).toBe(false);
    expect(loadConfig({ MCP_APP_ENABLED: 'false' }).mcpAppEnabled).toBe(false);
    expect(loadConfig({ MCP_ENABLED: 'false', MCP_APP_ENABLED: 'true' }).mcpAppEnabled).toBe(false);
    expect(
      loadConfig({
        NODE_ENV: 'production',
        MCP_ENABLED: 'true',
        MCP_APP_ENABLED: 'true',
        PUBLIC_ORIGIN: ORIGIN,
      }).mcpAppEnabled,
    ).toBe(true);
  });

  it('reads the first viewer file that exists, and none when there is none', () => {
    expect(readViewer(['/no/such/viewer.html'])).toBeUndefined();
    expect(readViewer(['/no/such/viewer.html', new URL(import.meta.url).pathname])).toContain(
      'readViewer',
    );
  });
});
