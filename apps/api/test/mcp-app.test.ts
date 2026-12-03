import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { catalog } from '@my-home/shared';
import { VIEWER_CONTRACT, ViewerScene } from '@my-home/shared/viewer';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadConfig } from '../src/core/config';
import { createRegistry, type ToolDescriptor } from '../src/mcp/registry';
import { APP_INSTRUCTIONS, INSTRUCTIONS } from '../src/mcp/server';
import { APP_TOOLS, CAPTURE_TOOLS, RENDER_TOOLS, TOOLS } from '../src/mcp/tools';
import {
  isPictureUri,
  isViewerUri,
  PICTURE_URI,
  pictureHtml,
  readViewer,
  VIEWER_MIME_TYPE,
  VIEWER_URI,
} from '../src/mcp/viewer';
import { CapturedPlan, ShownHome } from '../src/read/shapes';
import { createTestApp } from './helpers';
import { keyOf, OWNER, release, speaker, type TestApp } from './mcp-speaker';

const ORIGIN = 'https://home.test';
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

describe('the MCP App on the endpoint (MCP_APP_ENABLED with a viewer)', () => {
  let ctx: TestApp;
  let key: string;
  let clock = new Date('2026-12-01T10:00:00.000Z');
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
      { viewer: () => VIEWER, now: () => clock },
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
      'capture_top_down',
    ]);
    const app = tools.slice(TOOLS.length);
    const declared = [...APP_TOOLS, ...CAPTURE_TOOLS];
    await expect(
      `${JSON.stringify(
        app.map((tool) => ({ ...tool, scope: declared.find((t) => t.name === tool.name)!.scope })),
        null,
        2,
      )}\n`,
    ).toMatchFileSnapshot('./__golden__/mcp-app-tools.json');
    expect(app[2]!._meta).toEqual({ ui: { resourceUri: PICTURE_URI } });
    expect(app[0]!._meta).toEqual({ ui: { resourceUri: VIEWER_URI } });
    expect(app[1]!._meta).toEqual({ ui: { visibility: ['app'] } });
    for (const tool of tools.slice(0, TOOLS.length)) expect(tool._meta).toBeUndefined();
  });

  it('lets show_home name the viewer and a capture tool the picture view, and only get_viewer_scene be for the app alone', () => {
    const all = [...TOOLS, ...APP_TOOLS, ...CAPTURE_TOOLS];
    expect(all.filter((t) => t.ui?.resourceUri !== undefined).map((t) => t.name)).toEqual([
      'show_home',
      'capture_top_down',
    ]);
    expect(APP_TOOLS[0]!.ui).toEqual({ resourceUri: VIEWER_URI });
    for (const tool of [...CAPTURE_TOOLS, ...RENDER_TOOLS]) {
      expect(tool.ui, tool.name).toEqual({ resourceUri: PICTURE_URI });
    }
    expect(all.filter((t) => t.ui?.visibility !== undefined).map((t) => t.name)).toEqual([
      'get_viewer_scene',
    ]);
    expect(APP_TOOLS.map((t) => t.scope)).toEqual(['home:read', 'home:read']);
    expect(CAPTURE_TOOLS.map((t) => t.scope)).toEqual(['home:read']);
    expect(all.filter((t) => t.limit !== undefined).map((t) => t.name)).toEqual([
      'capture_top_down',
    ]);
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

  it('reads the picture view: the same HTML, marked to show the pictures of an answer', async () => {
    const { result } = await rpc('resources/read', { uri: PICTURE_URI });
    const marked = VIEWER.replace('<html>', '<html data-view="pictures">');
    expect(marked).not.toBe(VIEWER);
    expect(pictureHtml(VIEWER)).toBe(marked);
    expect(result).toEqual({
      contents: [
        {
          uri: PICTURE_URI,
          mimeType: VIEWER_MIME_TYPE,
          text: marked,
          _meta: { ui: { csp: {}, prefersBorder: true } },
        },
      ],
    });
    expect(pictureHtml('<!DOCTYPE html>\n<html lang="en"><body></body></html>')).toBe(
      '<!DOCTYPE html>\n<html data-view="pictures" lang="en"><body></body></html>',
    );
    expect(() => pictureHtml('<body></body>')).toThrow(/no <html>/);
    expect(isPictureUri('ui://my-home/picture/v2.html')).toBe(true);
    expect(isPictureUri(VIEWER_URI)).toBe(false);
    expect(isViewerUri(PICTURE_URI)).toBe(false);
  });

  it('answers a capture in the shape a model and a client take: what the picture shows as text, then the picture, and the picture view named', async () => {
    const { tools } = (await rpc('tools/list')).result as { tools: ToolDescriptor[] };
    expect(tools.find((t) => t.name === 'capture_top_down')!._meta).toEqual({
      ui: { resourceUri: PICTURE_URI },
    });
    const result = (await call('capture_top_down', { width: 512 })) as unknown as Record<
      string,
      unknown
    >;
    expect(Object.keys(result).sort()).toEqual(['_meta', 'content', 'structuredContent']);
    expect(result._meta).toEqual({
      'my-home/pictures': [
        {
          mimeType: 'image/png',
          data: (result.content as { data?: string }[])[1]!.data,
        },
      ],
    });
    const plain = (await call('get_home')) as unknown as Record<string, unknown>;
    expect(Object.keys(plain).sort()).toEqual(['content', 'structuredContent']);
    const content = result.content as Record<string, unknown>[];
    expect(content.map((block) => Object.keys(block).sort())).toEqual([
      ['text', 'type'],
      ['data', 'mimeType', 'type'],
    ]);
    const stated = (
      result.structuredContent as {
        images: {
          label: string;
          taken: {
            metresPerPixel: number;
            rectangle: { minX: number; minZ: number; maxX: number; maxZ: number };
          };
        }[];
      }
    ).images[0]!;
    const { rectangle, metresPerPixel } = stated.taken;
    expect(content[0]).toEqual({
      type: 'text',
      text: `Plan of the Souterrain from above: x ${rectangle.minX} to ${rectangle.maxX} m, z ${rectangle.minZ} to ${rectangle.maxZ} m, ${metresPerPixel} m per pixel`,
    });
    expect(String(content[0]!.text)).toMatch(
      /^Plan of the Souterrain from above: x -?[\d.]+ to -?[\d.]+ m, z -?[\d.]+ to -?[\d.]+ m, 0\.\d+ m per pixel$/,
    );
    expect(content[1]).toMatchObject({ type: 'image', mimeType: 'image/png' });
    expect(Buffer.from(content[1]!.data as string, 'base64').toString('base64')).toBe(
      content[1]!.data,
    );
    expect(String(content[0]!.text).startsWith(`${stated.label}: `)).toBe(true);
    expect(
      content.some((block) => block.type === 'text' && String(block.text).startsWith('{')),
    ).toBe(false);
    expect(JSON.stringify(result.structuredContent)).not.toContain('base64');
    expect(JSON.stringify(result.structuredContent).length).toBeLessThan(2000);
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

  it('capture_top_down: what the plan shows, then the plan as a PNG, and beside them what the picture covers', async () => {
    const result = await call('capture_top_down');
    expect(result.isError).toBeUndefined();
    expect(result.content.map((c) => c.type)).toEqual(['text', 'image']);
    const plan = CapturedPlan.parse(result.structuredContent);
    expect(result.content[0]!.text).toMatch(
      /^Plan of the Souterrain from above: x .* m per pixel$/,
    );
    expect(plan).toMatchObject({ level: { id: 'souterrain' }, room: null });
    const [image] = plan.images;
    expect(image).toMatchObject({
      index: 0,
      label: 'Plan of the Souterrain from above',
      mimeType: 'image/png',
      taken: { kind: 'plan', labels: true },
    });
    const png = Buffer.from(result.content[1]!.data!, 'base64');
    expect(result.content[1]!.mimeType).toBe('image/png');
    expect(png.subarray(1, 4).toString('latin1')).toBe('PNG');
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([image!.width, image!.height]);
    expect(Math.max(image!.width, image!.height)).toBe(1024);
    expect(png.length).toBeLessThan(300_000);
    expect(JSON.stringify(result.structuredContent)).not.toContain(
      result.content[1]!.data!.slice(0, 40),
    );
    const { rectangle, metresPerPixel } = image!.taken;
    expect((rectangle.maxX - rectangle.minX) / metresPerPixel).toBeCloseTo(image!.width, 0);
    expect((await call('capture_top_down')).content[1]!.data).toBe(result.content[1]!.data);
  });

  it('capture_top_down: one room, a smaller picture, without labels', async () => {
    const result = await call('capture_top_down', { roomId: KITCHEN, width: 512, labels: false });
    const plan = CapturedPlan.parse(result.structuredContent);
    expect(plan.room).toEqual({ id: KITCHEN, name: 'Kitchen' });
    expect(plan.images[0]).toMatchObject({
      label: 'Plan of the Kitchen from above',
      taken: { labels: false },
    });
    expect(Math.max(plan.images[0]!.width, plan.images[0]!.height)).toBe(512);
    expect((await failure('capture_top_down', { roomId: 'no-such-room' })).code).toBe('not-found');
    expect((await failure('capture_top_down', { roomId: 'ground-floor-interior' })).code).toBe(
      'not-found',
    );
    expect((await failure('capture_top_down', { width: 2048 })).code).toBe('invalid');
    expect((await failure('capture_top_down', { style: 'render' })).code).toBe('invalid');
  });

  it('capture_top_down: the thirty-first call of a minute is limited, another grant is not', async () => {
    clock = new Date(clock.getTime() + 120_000);
    for (let n = 0; n < 30; n++) {
      expect(
        (await call('capture_top_down', { width: 512 })).isError,
        `call ${n + 1}`,
      ).toBeUndefined();
    }
    const limited = await call('capture_top_down', { width: 512 });
    expect(limited.isError).toBe(true);
    expect(limited.content.map((c) => c.type)).toEqual(['text']);
    expect(JSON.parse(limited.content[0]!.text)).toEqual({
      code: 'limited',
      message: 'Too many calls: try again in 60 seconds',
      retryAfterSeconds: 60,
    });
    const other = speaker(
      () => ctx,
      () => otherKey,
    );
    const otherKey = await keyOf(ctx);
    expect((await other.call('capture_top_down', { width: 512 })).isError).toBeUndefined();
    expect((await call('show_home')).isError).toBeUndefined();
    clock = new Date(clock.getTime() + 61_000);
    expect((await call('capture_top_down', { width: 512 })).isError).toBeUndefined();
  });

  it('never answers a forbidden key or a link, in either tool or in the resource list', async () => {
    clock = new Date(clock.getTime() + 120_000);
    const everything = [
      await answer('show_home'),
      await answer('show_home', { roomId: KITCHEN }),
      await answer('get_viewer_scene'),
      (await call('capture_top_down')).structuredContent,
      (await rpc('resources/list')).result,
      (await rpc('tools/list')).result,
    ];
    const keys = keysOf(everything.slice(0, 5));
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
    await call(
      'capture_top_down',
      { width: 512 },
      { 'openai/userLocation': { city: 'HINTED-CITY' } },
    );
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

  it('says in the access status that the viewer is offered, for the Connect AI page', async () => {
    const status = await ctx.app.inject({
      method: 'GET',
      url: '/api/access/status',
      headers: OWNER,
    });
    expect(status.json()).toMatchObject({ enabled: true, viewer: true });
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
      expect(resources.map((r) => [r.uri, r.mimeType])).toEqual([
        [VIEWER_URI, VIEWER_MIME_TYPE],
        [PICTURE_URI, VIEWER_MIME_TYPE],
      ]);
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
    ['MCP_APP_ENABLED is false', { MCP_APP_ENABLED: 'false' }, () => VIEWER, []],
    ['the viewer is not built', { MCP_APP_ENABLED: 'true' }, () => undefined, ['capture_top_down']],
  ] as const;

  it.each(cases)('offers no viewer and no resource when %s', async (_name, env, viewer, more) => {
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
      expect(tools.map((t) => t.name)).toEqual([...TOOLS.map((t) => t.name), ...more]);
      for (const tool of tools) expect(tool._meta, tool.name).toBeUndefined();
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
      const status = await ctx.app.inject({
        method: 'GET',
        url: '/api/access/status',
        headers: OWNER,
      });
      expect(status.json()).toMatchObject({ enabled: true, viewer: false });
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
