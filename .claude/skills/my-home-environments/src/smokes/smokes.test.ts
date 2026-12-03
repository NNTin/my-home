import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { ensurePlaywright, PLAYWRIGHT_VERSION } from '../browser/playwright';
import { actionsOf, SCREENSHOT_OPTIONS } from '../browser/screenshot';
import { parseOptions } from '../args';
import { screenshot } from '../commands/screenshot';
import { REPO, smoke, type SmokeDeps } from '../commands/smoke';
import { EXIT, execute } from '../exit';
import { fakeSite, status } from '../fixtures';
import { BOT, captureIo, clientDeps, fakeFetch, siteToken } from '../testing';
import { greyPng } from './png';

interface Spawned {
  readonly command: string;
  readonly args: readonly string[];
  readonly env: NodeJS.ProcessEnv;
}

function playwrightDir(version = PLAYWRIGHT_VERSION): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'playwright-test-'));
  mkdirSync(path.join(dir, 'node_modules/playwright'), { recursive: true });
  writeFileSync(
    path.join(dir, 'node_modules/playwright/package.json'),
    JSON.stringify({ version }),
  );
  return dir;
}

function world(
  options: { code?: number; keys?: 'on' | 'off' | 'odd'; env?: NodeJS.ProcessEnv } = {},
) {
  const spawned: Spawned[] = [];
  const warnings: string[] = [];
  const site = fakeSite((request) => {
    if (request.path === '/api/access/keys') {
      if (options.keys === 'off') return status(404, { message: 'MCP is off' });
      return status(201, {
        key: options.keys === 'odd' ? 'something else' : 'mhk_key1',
        grant: {
          id: '00000000-0000-4000-8000-000000000001',
          kind: 'key',
          name: 'x',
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
        },
      });
    }
    if (request.path.endsWith('/revoke')) return status(204, '');
    return status(404, {});
  });
  const fetch = fakeFetch((url) => {
    if (url === 'https://api.github.com/user') return BOT;
    return siteToken('site-token-1');
  }).fetch;
  const deps: SmokeDeps = {
    spawn: async (command, args, env) => {
      spawned.push({ command, args, env });
      return command === 'sh' ? 0 : (options.code ?? 0);
    },
    warn: (message) => warnings.push(message),
    env: {
      PATH: '/usr/bin:/bin',
      TMPDIR: '/tmp/smokes',
      MY_HOME_PLAYWRIGHT_DIR: playwrightDir(),
      ...options.env,
    },
    client: () => clientDeps(fetch),
    now: () => new Date(2026, 11, 3, 12, 0, 0),
    connect: site.connect,
  };
  const programs = () => spawned.filter((call) => call.command !== 'sh');
  return { deps, spawned, programs, warnings, site };
}

async function run(command: ReturnType<typeof smoke>, args: string[]) {
  const io = captureIo();
  const code = await execute(command, args, io);
  return { code, io };
}

describe('the smoke launchers', () => {
  it('catalog-smoke refuses production before anything runs', async () => {
    const w = world();
    const { code, io } = await run(
      smoke('catalog-smoke', () => w.deps),
      ['production'],
    );
    expect(code).toBe(EXIT.usage);
    expect(io.errors()).toContain("unknown environment 'production' (use staging or preview)");
    expect([w.spawned, w.site.sent]).toEqual([[], []]);
  });

  it('walk-smoke runs its program with the site token, an absolute default --out and its exit code', async () => {
    const w = world({ code: 3 });
    const { code } = await run(
      smoke('walk-smoke', () => w.deps),
      ['staging'],
    );
    expect(code).toBe(3);
    const [call] = w.programs();
    expect(call?.args.slice(-1)).toEqual(['/tmp/smokes/my-home-staging-walk-20261203-120000.png']);
    expect(call?.args.some((arg) => arg.endsWith('/walk-smoke.mjs'))).toBe(true);
    expect(call?.env.SITE_TOKEN).toBe('site-token-1');
    expect(call?.env.SITE_BASE).toBe('https://home-staging.nntin.xyz');
  });

  it.each([
    ['camera-smoke', ['--out', 'shot.jpg']],
    ['walk-smoke', ['--shard', '1/2']],
    ['light-smoke', ['--out', 'x.png']],
    ['mobile-smoke', ['--shard', 'two']],
    ['mobile-smoke', ['extra']],
  ] as const)('%s %j is a usage error and runs nothing', async (name, args) => {
    const w = world();
    expect(
      (
        await run(
          smoke(name, () => w.deps),
          ['staging', ...args],
        )
      ).code,
    ).toBe(EXIT.usage);
    expect(w.spawned).toEqual([]);
  });

  it('mobile-smoke passes the shard and the home, and a token that lives 45 minutes', async () => {
    const w = world();
    await run(
      smoke('mobile-smoke', () => w.deps),
      ['staging', '--out', '/tmp/m.png', '--home', 'home', '--shard', '2/4'],
    );
    const [call] = w.programs();
    expect(call?.args.slice(-2)).toEqual(['/tmp/m.png', 'home']);
    expect(call?.env.SMOKE_SHARD).toBe('2/4');
    expect(call?.env.SITE_TOKEN_MIN_TTL).toBe('2700');
  });

  it('light-smoke takes only the shard', async () => {
    const w = world();
    await run(
      smoke('light-smoke', () => w.deps),
      ['preview', '--shard', '1/2'].map((arg) => arg),
    );
    expect(w.programs()).toEqual([]);
    const preview = world({ env: { PREVIEW_HOST: 'p.example' } });
    await run(
      smoke('light-smoke', () => preview.deps),
      ['preview', '--shard', '1/2'],
    );
    const [call] = preview.programs();
    expect(call?.args.at(-1)?.endsWith('/light-smoke.mjs')).toBe(true);
    expect(call?.env.SMOKE_SHARD).toBe('1/2');
    expect(call?.env.SITE_BASE).toBe('https://p.example');
  });

  it('compass-smoke hands its program a synthetic photo that is a PNG', async () => {
    const w = world();
    let photo = '';
    const deps = {
      ...w.deps,
      spawn: async (command: string, args: readonly string[]) => {
        if (command !== 'sh')
          photo = readFileSync(args.at(-1) ?? '')
            .subarray(1, 4)
            .toString();
        return 0;
      },
    };
    expect(
      (
        await run(
          smoke('compass-smoke', () => deps),
          ['staging'],
        )
      ).code,
    ).toBe(EXIT.ok);
    expect(photo).toBe('PNG');
  });

  it('mcp-app-host makes a read key of one hour under its own name, gives it to the program, and revokes it', async () => {
    const w = world();
    const out = path.join(tmpdir(), 'view.html');
    const { code, io } = await run(
      smoke('mcp-app-host', () => w.deps),
      ['staging', '--room', 'Kitchen', '--out', out],
    );
    expect(code).toBe(EXIT.ok);
    expect(w.site.lines()).toEqual([
      'staging POST /api/access/keys {"name":"mcp-app-host.sh","scopes":["home:read"],"expiresIn":"1h"}',
      'staging POST /api/access/grants/00000000-0000-4000-8000-000000000001/revoke',
    ]);
    const [call] = w.programs();
    expect(call?.command).toBe('node');
    expect(call?.args.slice(-2)).toEqual([out, 'Kitchen']);
    expect([call?.env.MCP_KEY, call?.env.SITE_BASE, call?.env.SITE_TOKEN]).toEqual([
      'mhk_key1',
      'https://home-staging.nntin.xyz',
      undefined,
    ]);
    expect(io.output() + io.errors()).not.toContain('mhk_');
  });

  it('mcp-app-host without --room shows the whole apartment, into the temp directory', async () => {
    const w = world();
    await run(
      smoke('mcp-app-host', () => w.deps),
      ['staging'],
    );
    expect(w.programs()[0]?.args.slice(-2)).toEqual([
      '/tmp/smokes/my-home-staging-mcp-app-20261203-120000.html',
      '',
    ]);
  });

  it('keeps the program exit code and revokes the key all the same', async () => {
    const w = world({ code: 7 });
    const { code } = await run(
      smoke('mcp-app-host', () => w.deps),
      ['staging', '--out', '/tmp/v.html'],
    );
    expect(code).toBe(7);
    expect(w.site.lines().at(-1)).toContain('/revoke');
  });

  it('MCP_APP_HOST_PROGRAM names another program', async () => {
    const w = world({ env: { MCP_APP_HOST_PROGRAM: '/stub/program.mjs' } });
    await run(
      smoke('mcp-app-host', () => w.deps),
      ['staging', '--out', '/tmp/v.html'],
    );
    expect(w.programs()[0]?.args[0]).toBe('/stub/program.mjs');
  });

  it.each([[path.join(REPO, 'view.html')], ['/tmp/view.txt']])(
    'mcp-app-host refuses --out %s before any key is made',
    async (out) => {
      const w = world();
      expect(
        (
          await run(
            smoke('mcp-app-host', () => w.deps),
            ['staging', '--out', out],
          )
        ).code,
      ).toBe(EXIT.usage);
      expect(w.site.sent).toEqual([]);
    },
  );

  it.each([['off'], ['odd']] as const)('without a usable key (%s) nothing runs', async (keys) => {
    const w = world({ keys });
    expect(
      (
        await run(
          smoke('mcp-app-host', () => w.deps),
          ['staging', '--out', '/tmp/v.html'],
        )
      ).code,
    ).toBe(EXIT.error);
    expect(w.programs()).toEqual([]);
  });

  it('mcp-app-smoke is a browser smoke: Playwright first, then the key, through the heavy queue when there is one', async () => {
    const w = world();
    await run(
      smoke('mcp-app-smoke', () => w.deps),
      ['staging'],
    );
    expect(w.spawned[0]?.command).toBe('sh');
    expect(w.programs()[0]?.env.MCP_KEY).toBe('mhk_key1');
    expect(w.programs()[0]?.env.MY_HOME_PLAYWRIGHT_DIR).toBe(w.deps.env.MY_HOME_PLAYWRIGHT_DIR);
  });

  it.each([[[]], [['--room']]])('mcp-app-host %j is a usage error', async (args) => {
    expect(
      (
        await run(
          smoke('mcp-app-host', () => world().deps),
          args,
        )
      ).code,
    ).toBe(EXIT.usage);
  });
});

describe('screenshot.sh (screenshot.test.sh)', () => {
  it.each([
    [['--wait', '6000']],
    [['--pad', '0,-44,2000']],
    [['--key', 'w,1500']],
    [['--key', 'q,45s']],
    [['--drag', '1,2,3']],
    [['--viewport', 'big']],
  ])('%j is a usage error', async (args) => {
    const w = world();
    expect(
      (
        await run(
          screenshot(() => w.deps),
          ['staging', ...args],
        )
      ).code,
    ).toBe(EXIT.usage);
    expect(w.spawned).toEqual([]);
  });

  it('the help names the amounts and no wait', async () => {
    const io = captureIo();
    await execute(screenshot(), ['--help'], io);
    expect(io.output()).toContain('--pad DX,DY,AMOUNT');
    expect(io.output()).not.toContain('--wait');
  });

  it('hands the program the actions in their order, the viewport and the flags', async () => {
    const w = world();
    await run(
      screenshot(() => w.deps),
      [
        'staging',
        '--canvas',
        '--viewport',
        '390x844',
        '--click-if-present',
        '.a',
        '--drag',
        '-300,0',
        '--click',
        'role=radio',
        '--pad',
        '0,-44,3m',
        '--key',
        'q,45deg',
        '--out',
        '/tmp/s.png',
        '--path',
        '?walk=first',
      ],
    );
    const [call] = w.programs();
    expect(call?.args.slice(-7)).toEqual([
      '/tmp/s.png',
      '/?walk=first',
      '390',
      '844',
      '[{"clickIfPresent":".a"},{"drag":[-300,0]},{"click":"role=radio"},{"pad":[0,-44,"3m"]},{"key":["q","45deg"]}]',
      '',
      'canvas',
    ]);
    expect(call?.env.SITE_TOKEN).toBe('site-token-1');
  });

  it('--check sets Playwright up and runs the program check', async () => {
    const w = world();
    expect(
      (
        await run(
          screenshot(() => w.deps),
          ['--check'],
        )
      ).code,
    ).toBe(EXIT.ok);
    expect(w.programs()[0]?.args.slice(-1)).toEqual(['--check']);
  });
});

describe('ensurePlaywright', () => {
  it('installs the pinned version when another one is there, through the heavy queue', async () => {
    const calls: string[][] = [];
    const dir = playwrightDir('1.0.0');
    await ensurePlaywright({
      spawn: async (_command, args) => {
        calls.push([...args]);
        return 0;
      },
      warn: () => {},
      env: { MY_HOME_PLAYWRIGHT_DIR: dir, PATH: '' },
    });
    expect(calls[0]?.slice(3)).toEqual([
      'npm',
      'install',
      '--save-exact',
      '--no-audit',
      '--no-fund',
      `playwright@${PLAYWRIGHT_VERSION}`,
    ]);
    expect(existsSync(path.join(dir, 'package.json'))).toBe(true);
  });

  it('installs Chromium when it is missing, and fails when that fails', async () => {
    const calls: string[][] = [];
    const env = { MY_HOME_PLAYWRIGHT_DIR: playwrightDir(), PATH: '' };
    await expect(
      ensurePlaywright({
        spawn: async (_command, args) => {
          calls.push([...args]);
          return 1;
        },
        warn: () => {},
        env,
      }),
    ).rejects.toThrow('installing Chromium failed');
    expect(calls.map((call) => call[3])).toEqual(['node', 'node_modules/.bin/playwright']);
  });
});

describe('greyPng', () => {
  it('is a PNG of the asked size whose pixels are grey', () => {
    const png = greyPng(4, 3);
    expect(png.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([4, 3]);
    const length = png.readUInt32BE(33);
    const rows = inflateSync(png.subarray(41, 41 + length));
    expect([rows.length, rows[0], rows[1]]).toEqual([3 * (1 + 4 * 3), 0, 150]);
  });
});

describe('actionsOf', () => {
  it('keeps the order of the actions', () => {
    const parsed = parseOptions(['--drag', '1,2', '--click', 'x'], SCREENSHOT_OPTIONS);
    expect(actionsOf(parsed)).toEqual([{ drag: [1, 2] }, { click: 'x' }]);
  });
});
