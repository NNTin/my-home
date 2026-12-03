import { existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { mcp, type McpDeps } from '../commands/mcp';
import { EXIT, execute } from '../exit';
import { fakeSite, status } from '../fixtures';
import { captureIo, clientDeps, fakeFetch, NOW, type Reply } from '../testing';
import { canonical, contractOf } from './decide';

const BASE = 'https://home-staging.nntin.xyz';
const grantId = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

function grant(n: number) {
  return {
    id: grantId(n),
    kind: 'key',
    name: 'mcp.sh',
    client: null,
    keyPrefix: 'mhk_',
    grantedBy: { username: null, actor: 'agent' },
    mine: true,
    scopes: ['home:read'],
    createdAt: '2026-01-01T00:00:00Z',
    expiresAt: null,
    lastAccessAt: null,
    lastTool: null,
    state: 'active',
    revokedAt: null,
    revokedBy: null,
  };
}

interface Stub {
  keys?: 'on' | 'off';
  revoke?: 'on' | 'off';
  edge?: 'open' | 'login';
  broken?: string;
  network?: 'up' | 'down';
  tools?: unknown[];
  viewer?: string;
}

function world(dir = mkdtempSync(path.join(tmpdir(), 'mcp-test-'))) {
  const stub: Stub = {};
  const revoked: string[] = [];
  const mcpCalls: string[] = [];
  let made = 0;
  const site = fakeSite((request) => {
    if (request.path === '/api/access/keys') {
      if (stub.keys === 'off') return status(404, { message: 'off' });
      made++;
      return status(201, { key: `mhk_key${made}`, grant: grant(made) });
    }
    const revoke = /^\/api\/access\/grants\/([^/]+)\/revoke$/.exec(request.path);
    if (revoke) {
      if (stub.revoke === 'off') return status(500, { message: 'no' });
      revoked.push(`mhk_key${Number(revoke[1]?.slice(-12))}`);
      return status(204, '');
    }
    return status(404, {});
  });
  const tools = [
    { name: 'whoami', title: 'Who am I' },
    { name: 'get_home', title: 'Home' },
  ];
  const fetch = fakeFetch((url, init): Reply => {
    if (stub.network === 'down') {
      throw Object.assign(new TypeError('fetch failed'), {
        cause: Object.assign(new Error('connect ETIMEDOUT 192.0.2.1:443'), { code: 'ETIMEDOUT' }),
      });
    }
    if (url !== `${BASE}/api/mcp`) throw new Error(`unexpected ${url}`);
    const method = init?.method ?? 'GET';
    const key = new Headers(init?.headers).get('authorization')?.replace('Bearer ', '') ?? '';
    mcpCalls.push(`${method} ${key || 'none'}`);
    if (stub.edge === 'login')
      return { status: 302, location: 'https://auth.nntin.xyz/application/o/authorize/?x=1' };
    if (method === 'OPTIONS') return { status: 204 };
    if (!key.startsWith('mhk_key') || revoked.includes(key)) {
      return {
        status: 401,
        headers: {
          'www-authenticate': `Bearer resource_metadata="${BASE}/.well-known/oauth-protected-resource"`,
        },
        body: {},
      };
    }
    if (method !== 'POST') return { status: 405, headers: { allow: 'POST, OPTIONS' }, body: {} };
    const rpc = JSON.parse(String(init?.body)) as {
      id: number;
      method: string;
      params: { name?: string };
    };
    if (rpc.method === stub.broken) return { status: 500, body: {} };
    const done = (result: unknown) => ({
      status: 200,
      body: { jsonrpc: '2.0', id: rpc.id, result },
    });
    switch (rpc.method) {
      case 'initialize':
        return done({ serverInfo: { name: 'my-home' } });
      case 'tools/list':
        return done({ tools: stub.tools ?? tools });
      case 'resources/read':
        return done({
          contents: [
            {
              mimeType: 'text/html;profile=mcp-app',
              text: `<html><head><title>${stub.viewer ?? 'my-home viewer'}</title></head></html>`,
              _meta: { ui: { csp: {} } },
            },
          ],
        });
      case 'tools/call':
        switch (rpc.params.name) {
          case 'get_home':
            return done({
              content: [{ type: 'text', text: '{}' }],
              structuredContent: { id: 'home', counts: { rooms: 10 } },
            });
          case 'show_home':
            return done({
              content: [],
              structuredContent: { focus: null, rooms: [{ id: 'kitchen' }] },
            });
          case 'get_viewer_scene':
            return done({
              content: [],
              structuredContent: { contract: 1, home: { rooms: [{ id: 'kitchen' }] } },
            });
          case 'get_room':
            return done({
              content: [
                { type: 'text', text: '{"code":"not-found","message":"Room \\"x\\" not found"}' },
              ],
              isError: true,
            });
          default:
            return {
              status: 200,
              body: {
                jsonrpc: '2.0',
                id: rpc.id,
                error: { code: -32602, message: 'Unknown tool: nope' },
              },
            };
        }
      default:
        return done({});
    }
  }).fetch;
  const client = clientDeps(fetch);
  const cacheDir = path.join(dir, 'cache');
  const settings = { ...client.settings, cacheDir };
  const env: NodeJS.ProcessEnv = {};
  const deps = (): McpDeps => ({ client: { ...client, settings }, connect: site.connect, env });
  const cache = path.join(cacheDir, 'home-staging.nntin.xyz.mcp-key.json');
  return {
    stub,
    env,
    dir,
    cache,
    revoked,
    mcpCalls,
    keyCalls: () => site.lines(),
    made: () => made,
    run: async (...args: string[]) => {
      const io = captureIo();
      const code = await execute(mcp(deps), args, io);
      return { code, io, out: io.output(), err: io.errors() };
    },
  };
}

function goldens(dir: string) {
  writeFileSync(
    path.join(dir, 'golden.json'),
    JSON.stringify([
      { name: 'whoami', title: 'Who am I', scope: null },
      { name: 'get_home', title: 'Home', scope: 'home:read' },
    ]),
  );
  writeFileSync(
    path.join(dir, 'other-golden.json'),
    JSON.stringify([{ name: 'whoami', title: 'Who am I', scope: null }]),
  );
  return { golden: path.join(dir, 'golden.json'), other: path.join(dir, 'other-golden.json') };
}

describe('mcp.sh (mcp.test.sh)', () => {
  it('tools prints tools/list, made one key of an hour, sent it as the bearer and cached it for its owner only', async () => {
    const w = world();
    const { code, out } = await w.run('staging', 'tools');
    expect(code).toBe(EXIT.ok);
    expect((JSON.parse(out) as { name: string }[]).map((tool) => tool.name)).toEqual([
      'whoami',
      'get_home',
    ]);
    expect(w.keyCalls()).toEqual([
      'staging POST /api/access/keys {"name":"mcp.sh","scopes":["home:read"],"expiresIn":"1h"}',
    ]);
    expect(w.mcpCalls).toEqual(['POST mhk_key1']);
    expect(statSync(w.cache).mode & 0o777).toBe(0o600);
    expect(JSON.parse(readFileSync(w.cache, 'utf8'))).toMatchObject({
      key: 'mhk_key1',
      id: grantId(1),
    });
  });

  it('call prints the structured answer and reuses the cached key; a tool error exits 22 with its sentence on stderr', async () => {
    const w = world();
    await w.run('staging', 'tools');
    const call = await w.run('staging', 'call', 'get_home');
    expect(JSON.parse(call.out)).toEqual({ id: 'home', counts: { rooms: 10 } });
    expect(w.made()).toBe(1);
    const error = await w.run('staging', 'call', 'get_room', '{"roomId":"x"}');
    expect([error.code, error.out]).toEqual([EXIT.http, '']);
    expect(error.err).toContain('"code":"not-found"');
  });

  it('an unknown tool, and arguments that are no JSON object, are errors', async () => {
    const w = world();
    const unknown = await w.run('staging', 'call', 'nope');
    expect(unknown.code).toBe(EXIT.error);
    expect(unknown.err).toContain('Unknown tool: nope');
    expect((await w.run('staging', 'call', 'get_home', 'not json')).code).toBe(EXIT.error);
  });

  it('key prints the cached key, replaced when about to expire; revoke revokes it and forgets it', async () => {
    const w = world();
    expect((await w.run('staging', 'key')).out).toBe('mhk_key1\n');
    const cached = JSON.parse(readFileSync(w.cache, 'utf8')) as { expires_at: number };
    writeFileSync(w.cache, JSON.stringify({ ...cached, expires_at: NOW / 1000 + 60 }));
    expect((await w.run('staging', 'key')).out).toBe('mhk_key2\n');
    await w.run('staging', 'revoke');
    expect(w.keyCalls()).toContain(`staging POST /api/access/grants/${grantId(2)}/revoke`);
    expect(existsSync(w.cache)).toBe(false);
    expect((await w.run('staging', 'revoke')).code).toBe(EXIT.ok);
  });

  it('the check passes against the golden: every method without a token, the preflight, the key, the contract, the revoke', async () => {
    const w = world();
    const { golden } = goldens(w.dir);
    w.env.CHECK_NAMES = path.join(w.dir, 'names');
    const { code, out } = await w.run('staging', 'check', '--golden', golden);
    expect(code).toBe(EXIT.ok);
    expect(w.mcpCalls.filter((call) => call.endsWith(' none'))).toHaveLength(4);
    expect(out).toMatch(/^ok {4}OPTIONS \/api\/mcp answers the preflight$/m);
    expect(out.match(/with a key is 405 with Allow/g)).toHaveLength(2);
    expect(out).toMatch(/^ok {4}tools\/list is the contract of this commit \(2 tools\)$/m);
    expect(out).toMatch(/^ok {4}get_home answers the home$/m);
    expect(out).toMatch(/^ok {4}the revoked key is refused$/m);
    expect(out).not.toMatch(/^(FAIL|skip)/m);
    expect(w.revoked).toEqual(['mhk_key1']);
    expect(existsSync(w.cache)).toBe(false);
    expect(w.keyCalls().some((line) => line.includes('DELETE'))).toBe(false);
    expect(readFileSync(w.env.CHECK_NAMES, 'utf8').trim().split('\n')).toHaveLength(
      (out.match(/^ok /gm) ?? []).length,
    );
  });

  it('a tools/list that differs from the golden fails, naming the check, and the key is revoked all the same', async () => {
    const w = world();
    const { other } = goldens(w.dir);
    const { code, out } = await w.run('staging', 'check', '--golden', other);
    expect(code).toBe(EXIT.error);
    expect(out).toMatch(/^FAIL {2}tools\/list is the contract/m);
    expect(w.revoked).toEqual(['mhk_key1']);
  });

  it('a step whose call fails fails the check, the steps after it still run, and the key is revoked', async () => {
    const w = world();
    const { golden } = goldens(w.dir);
    w.stub.broken = 'tools/list';
    const { code, out } = await w.run('staging', 'check', '--golden', golden);
    expect(code).toBe(EXIT.error);
    expect(out).toMatch(/^FAIL {2}tools\/list is the contract/m);
    expect(out).toMatch(/^ok {4}get_home answers the home$/m);
    expect(w.revoked).toEqual(['mhk_key1']);
  });

  it('a revoke the api refuses fails the check and keeps the key to revoke later; revoke fails until the api confirms', async () => {
    const w = world();
    const { golden } = goldens(w.dir);
    w.stub.broken = 'initialize';
    w.stub.revoke = 'off';
    const { out } = await w.run('staging', 'check', '--golden', golden);
    expect(out).toMatch(/^FAIL {2}the key is revoked$/m);
    expect(existsSync(w.cache)).toBe(true);
    expect((await w.run('staging', 'revoke')).code).not.toBe(EXIT.ok);
    expect(existsSync(w.cache)).toBe(true);
    w.stub.revoke = 'on';
    await w.run('staging', 'revoke');
    expect(w.revoked).toEqual(['mhk_key1']);
    expect(existsSync(w.cache)).toBe(false);
  });

  describe('with the MCP App', () => {
    function app(dir: string, render: boolean) {
      const appDir = path.join(dir, 'app');
      mkdirSync(appDir, { recursive: true });
      const base = [
        { name: 'whoami', title: 'Who am I', scope: null },
        { name: 'get_home', title: 'Home', scope: 'home:read' },
      ];
      const show = {
        name: 'show_home',
        title: 'Show the home',
        scope: 'home:read',
        _meta: { ui: { resourceUri: 'ui://my-home/viewer/v1.html' } },
      };
      const appTools = render
        ? [show, { name: 'capture_top_down', title: 'The drawn plan', scope: 'home:read' }]
        : [show];
      writeFileSync(path.join(appDir, 'golden.json'), JSON.stringify(base));
      writeFileSync(path.join(appDir, 'mcp-app-tools.json'), JSON.stringify(appTools));
      const strip = (tools: Record<string, unknown>[]) =>
        tools.map(({ scope: _scope, ...rest }) => rest);
      const renderTools = [
        { name: 'capture_top_down', title: 'Plan from above', scope: 'home:read' },
        { name: 'capture_current_view', title: 'Picture of the 3D view', scope: 'home:read' },
      ];
      if (render)
        writeFileSync(path.join(appDir, 'mcp-render-tools.json'), JSON.stringify(renderTools));
      return {
        golden: path.join(appDir, 'golden.json'),
        withApp: strip([...base, ...appTools]),
        withRender: strip([...base, show, ...renderTools]),
        base: strip(base),
      };
    }

    it('passes against both goldens, reads the viewer, calls show_home and the scene', async () => {
      const w = world();
      const a = app(w.dir, false);
      w.stub.tools = a.withApp;
      w.env.MCP_APP = 'required';
      const { code, out } = await w.run('staging', 'check', '--golden', a.golden);
      expect(code).toBe(EXIT.ok);
      expect(out).toMatch(
        /^ok {4}tools\/list is the contract of this commit with the MCP App \(3 tools\)$/m,
      );
      expect(out).toMatch(
        /^ok {4}resources\/read answers the viewer, with a policy that declares nothing$/m,
      );
      expect(out).toMatch(/^ok {4}show_home answers the apartment and its rooms$/m);
      expect(out).toMatch(/^ok {4}get_viewer_scene answers the scene of contract 1$/m);
      expect(out).not.toMatch(/^(FAIL|skip)/m);
    });

    it('a resource that is not the viewer fails', async () => {
      const w = world();
      const a = app(w.dir, false);
      w.stub.tools = a.withApp;
      w.stub.viewer = 'another page';
      expect((await w.run('staging', 'check', '--golden', a.golden)).out).toMatch(
        /^FAIL {2}resources\/read answers the viewer/m,
      );
    });

    it('without the app listed it passes where the app is not required, and fails where it is', async () => {
      const w = world();
      const a = app(w.dir, false);
      const optional = await w.run('staging', 'check', '--golden', a.golden);
      expect(optional.code).toBe(EXIT.ok);
      expect(optional.out).not.toContain('resources/read');
      w.env.MCP_APP = 'required';
      const required = await w.run('staging', 'check', '--golden', a.golden);
      expect(required.code).toBe(EXIT.error);
      expect(required.out).toMatch(
        /^FAIL {2}tools\/list has the MCP App \(it is the contract without show_home/m,
      );
    });

    it('with the 3D pictures it passes against the three goldens; without them it fails only where they are required', async () => {
      const w = world();
      const a = app(w.dir, true);
      w.stub.tools = a.withRender;
      w.env.MCP_APP = 'required';
      w.env.MCP_RENDER = 'required';
      const all = await w.run('staging', 'check', '--golden', a.golden);
      expect(all.code).toBe(EXIT.ok);
      expect(all.out).toMatch(
        /^ok {4}tools\/list is the contract of this commit with the MCP App and its 3D pictures \(5 tools\)$/m,
      );
      w.stub.tools = a.withApp;
      const missing = await w.run('staging', 'check', '--golden', a.golden);
      expect(missing.code).toBe(EXIT.error);
      expect(missing.out).toMatch(
        /^FAIL {2}tools\/list has the 3D pictures \(it is the contract without them/m,
      );
      delete w.env.MCP_RENDER;
      const optional = await w.run('staging', 'check', '--golden', a.golden);
      expect(optional.code).toBe(EXIT.ok);
      expect(optional.out).toMatch(
        /^ok {4}tools\/list is the contract of this commit with the MCP App \(4 tools\)$/m,
      );
    });
  });

  it('while the edge asks for a login the check is skipped with a warning and no key; with MCP_EDGE=required it fails', async () => {
    const w = world();
    const { golden } = goldens(w.dir);
    w.stub.edge = 'login';
    const skipped = await w.run('staging', 'check', '--golden', golden);
    expect(skipped.code).toBe(EXIT.ok);
    expect(skipped.out).toMatch(/^skip {2}the edge still asks for a login on \/api\/mcp/m);
    expect(skipped.out).toMatch(/^::warning::mcp on staging was skipped/m);
    expect(w.made()).toBe(0);
    w.env.MCP_EDGE = 'required';
    expect((await w.run('staging', 'check', '--golden', golden)).code).toBe(EXIT.error);
  });

  it('a call exits 7 when the edge asks for a login, naming the exception', async () => {
    const w = world();
    w.stub.edge = 'login';
    const { code, err } = await w.run('staging', 'tools');
    expect(code).toBe(EXIT.login);
    expect(err).toContain('its exception is not in place');
  });

  it('where no key can be made it says MCP may be off', async () => {
    const w = world();
    w.stub.keys = 'off';
    expect((await w.run('production', 'tools')).err).toContain('is MCP on there');
  });

  it('a request the network never answered fails, saying where it tried, and the key appears nowhere', async () => {
    const w = world();
    const { golden } = goldens(w.dir);
    w.stub.network = 'down';
    const { code, err, out } = await w.run('staging', 'check', '--golden', golden);
    expect(code).not.toBe(EXIT.ok);
    expect(err).toContain('connect ETIMEDOUT 192.0.2.1:443');
    expect(err).toContain("this machine's Cloudflare location: not known");
    expect(err).toContain('name it, wait or run the job again, and build no workaround');
    expect(`${err}${out}`).not.toMatch(/mhk_|authorization/i);
    w.env.SITE_EDGE_LOCATION = 'DFW';
    expect((await w.run('staging', 'check', '--golden', golden)).err).toContain(
      "this machine's Cloudflare location: DFW",
    );
  });

  it.each([[['staging']], [['staging', 'dance']], [['nowhere', 'tools']]])(
    '%j is a usage error',
    async (args) => {
      expect((await world().run(...args)).code).toBe(EXIT.usage);
    },
  );
});

describe('the contract', () => {
  it('compares with sorted keys and without the scope', () => {
    expect(canonical({ b: 1, a: [{ d: 2, c: 3 }] })).toBe('{"a":[{"c":3,"d":2}],"b":1}');
    expect(
      contractOf([{ title: 'x', name: 'a' }], {
        base: [{ name: 'a', title: 'x', scope: null }],
        app: null,
        render: null,
      }),
    ).toBe('base');
    expect(contractOf(null, { base: [], app: null, render: null })).toBe('none');
  });
});
