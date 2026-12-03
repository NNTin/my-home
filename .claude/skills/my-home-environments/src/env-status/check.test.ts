import { describe, expect, it } from 'vitest';
import { SiteClient } from '../client/site';
import { envStatus } from '../commands/env-status';
import { EXIT, execute } from '../exit';
import {
  BOT,
  captureIo,
  clientDeps,
  fakeFetch,
  fakeGh,
  NOW,
  type Route,
  siteToken,
} from '../testing';
import { type CheckDeps, checkProduction, checkStaging, type Clock, githubView } from './check';

const REPO = 'NNTin/my-home';

function ago(minutes: number): string {
  return new Date(NOW - minutes * 60_000).toISOString();
}

interface RunSpec {
  id: number;
  event: string;
  branch: string;
  sha: string;
  createdMinutesAgo?: number;
}

function run(spec: RunSpec) {
  return {
    databaseId: spec.id,
    event: spec.event,
    headBranch: spec.branch,
    headSha: spec.sha,
    status: 'completed',
    conclusion: null,
    createdAt: ago(spec.createdMinutesAgo ?? 120),
    url: `https://example.test/run/${spec.id}`,
  };
}

function jobs(
  publishStatus: string,
  publishConclusion: string,
  completedMinutesAgo: number | null,
  deploy: string,
) {
  return {
    jobs: [
      { name: 'check', status: 'completed', conclusion: 'success' },
      {
        name: 'publish',
        status: publishStatus,
        conclusion: publishConclusion || null,
        completedAt: completedMinutesAgo === null ? null : ago(completedMinutesAgo),
      },
      {
        name: 'deploy',
        status: deploy ? 'completed' : 'queued',
        conclusion: deploy || null,
      },
    ],
  };
}

class World {
  head = '';
  runs: unknown[] = [];
  jobs = new Map<number, unknown>();

  gh() {
    return fakeGh((args) => {
      const key = `${args[0]} ${args[1]}`;
      if (key === `api repos/${REPO}/commits/main`) return { sha: this.head };
      if (key === 'run list') return this.runs;
      if (key === 'run view') return this.jobs.get(Number(args[2])) ?? { jobs: [] };
      if (key === 'pr list') return [{ number: 42 }];
      if (key === 'auth status') return '';
      return new Error(`unexpected gh ${args.join(' ')}`);
    });
  }

  view() {
    return githubView(this.gh().gh, REPO);
  }
}

function clock(staleMinutes = 60): Clock {
  return { now: () => NOW, staleMinutes };
}

describe('production freshness (env-status.test.sh)', () => {
  const world = new World();
  world.head = 'new0000000000';
  world.runs = [run({ id: 1, event: 'push', branch: 'main', sha: world.head })];

  it('runs main HEAD: OK', async () => {
    expect((await checkProduction(world.head, world.view(), clock())).state).toBe('OK');
  });

  it('publish still queued with a null conclusion: PENDING, no shifted field', async () => {
    world.jobs.set(1, jobs('in_progress', '', null, ''));
    expect((await checkProduction('old0000000000', world.view(), clock())).state).toBe('PENDING');
  });

  it('publish failed: CI_FAILED', async () => {
    world.jobs.set(1, jobs('completed', 'failure', 5, ''));
    expect((await checkProduction('old0000000000', world.view(), clock())).state).toBe('CI_FAILED');
  });

  it('publish skipped: CI_FAILED', async () => {
    world.jobs.set(1, jobs('completed', 'skipped', null, ''));
    expect((await checkProduction('old0000000000', world.view(), clock())).state).toBe('CI_FAILED');
  });

  it('published 10 min ago, deploy job failed: DEPLOYING, naming the failed deploy', async () => {
    world.jobs.set(1, jobs('completed', 'success', 10, 'failure'));
    const fresh = await checkProduction('old0000000000', world.view(), clock());
    expect(fresh.state).toBe('DEPLOYING');
    expect(fresh.message).toContain('deploy failure');
  });

  it('published 61 min ago, not caught up: BROKEN; STALE_MINUTES=90 keeps it DEPLOYING', async () => {
    world.jobs.set(1, jobs('completed', 'success', 61, 'success'));
    expect((await checkProduction('old0000000000', world.view(), clock())).state).toBe('BROKEN');
    expect((await checkProduction('old0000000000', world.view(), clock(90))).state).toBe(
      'DEPLOYING',
    );
  });

  it('no CI run for HEAD yet: PENDING', async () => {
    const empty = new World();
    empty.head = world.head;
    expect((await checkProduction('old0000000000', empty.view(), clock())).state).toBe('PENDING');
  });
});

describe('staging freshness (env-status.test.sh)', () => {
  function world() {
    const w = new World();
    w.runs = [
      run({ id: 13, event: 'push', branch: 'main', sha: 'pr0000000000', createdMinutesAgo: 2 }),
      run({
        id: 12,
        event: 'pull_request',
        branch: 'feat/x',
        sha: 'fork00000000',
        createdMinutesAgo: 5,
      }),
      run({ id: 11, event: 'push', branch: 'v1.2.3', sha: 'tag0000000000', createdMinutesAgo: 30 }),
      run({
        id: 10,
        event: 'workflow_dispatch',
        branch: 'feat/old',
        sha: 'old0000000000',
        createdMinutesAgo: 200,
      }),
    ];
    w.jobs.set(13, jobs('in_progress', '', null, ''));
    w.jobs.set(12, jobs('completed', 'success', 4, 'success'));
    w.jobs.set(11, jobs('completed', 'success', 20, 'failure'));
    w.jobs.set(10, jobs('completed', 'success', 190, 'success'));
    return w;
  }

  it("runs the newest published image; a pull request's newer one is not for staging", async () => {
    expect((await checkStaging('tag0000000000', world().view(), clock())).state).toBe('OK');
  });

  it('tag published 20 min ago, deploy failed: DEPLOYING, a newer main still publishing', async () => {
    const fresh = await checkStaging('old0000000000', world().view(), clock());
    expect(fresh.state).toBe('DEPLOYING');
    expect(fresh.message).toContain('newer: main is still publishing');
    expect(fresh.ref).toBe('dispatch of feat/old');
  });

  it('a newer main publish failed, the tag still deploying: DEPLOYING, naming the failure', async () => {
    const w = world();
    w.runs = [
      run({ id: 14, event: 'push', branch: 'main', sha: 'pr0000000000', createdMinutesAgo: 1 }),
      ...w.runs,
    ];
    w.jobs.set(14, jobs('completed', 'failure', 1, ''));
    const fresh = await checkStaging('old0000000000', w.view(), clock());
    expect(fresh.state).toBe('DEPLOYING');
    expect(fresh.message).toContain('newer: main publish failed (publish)');
  });

  it('tag published 75 min ago, not caught up: BROKEN', async () => {
    const w = world();
    w.jobs.set(11, jobs('completed', 'success', 75, 'failure'));
    expect((await checkStaging('old0000000000', w.view(), clock())).state).toBe('BROKEN');
  });

  it('a gh call that fails is UNKNOWN', async () => {
    const failing = githubView(fakeGh(() => new Error('gh: HTTP 502')).gh, REPO);
    expect((await checkStaging('x', failing, clock())).state).toBe('UNKNOWN');
  });

  it('a changed gh answer fails with the field it is about, not with a shifted column', async () => {
    const w = world();
    w.runs = [{ ...run({ id: 9, event: 'push', branch: 'main', sha: 's' }), headSha: 7 }];
    await expect(checkStaging('x', w.view(), clock())).rejects.toThrow(/0\.headSha/);
  });
});

const HEALTHY: Record<string, Route> = {
  'https://api.github.com/user': () => BOT,
  'https://home-staging.nntin.xyz/agent-auth/token': () => siteToken(),
  'https://home-staging.nntin.xyz/api/health/live': () => ({
    status: 200,
    body: { status: 'ok', uptime: 1, commit: 'tag0000000000' },
  }),
  'https://home-staging.nntin.xyz/api/health': () => ({
    status: 200,
    body: { status: 'ok', uptime: 1, db: { status: 'ok', driver: 'postgres' } },
  }),
  'https://home-staging.nntin.xyz/': () => ({ status: 200, body: '<!doctype html><html></html>' }),
};

function route(table: Record<string, Route>): Route {
  return (url, init) => {
    const key = Object.keys(table)
      .filter((prefix) => url.startsWith(prefix))
      .sort((a, b) => b.length - a.length)[0];
    if (!key) throw new Error(`unexpected ${url}`);
    return table[key]!(url, init);
  };
}

function deps(table: Record<string, Route>, gh = new World()): CheckDeps & { warnings: string[] } {
  const warnings: string[] = [];
  const fetch = fakeFetch(route(table)).fetch;
  const client = clientDeps(fetch);
  return {
    client: (site) => new SiteClient(site, client),
    github: githubView(gh.gh().gh, REPO),
    probes: 3,
    intervalSeconds: 40,
    staleMinutes: 60,
    now: () => NOW,
    sleep: async () => {},
    warn: (message) => warnings.push(message),
    warnings,
  };
}

function stagingWorld() {
  const w = new World();
  w.runs = [
    run({ id: 11, event: 'push', branch: 'v1.2.3', sha: 'tag0000000000', createdMinutesAgo: 30 }),
  ];
  w.jobs.set(11, jobs('completed', 'success', 20, 'success'));
  return w;
}

describe('env-status.sh', () => {
  it('prints the lines of a healthy environment and exits 0', async () => {
    const io = captureIo();
    const code = await execute(
      envStatus(() => deps(HEALTHY, stagingWorld())),
      ['staging'],
      io,
    );
    expect(code).toBe(EXIT.ok);
    expect(io.output()).toBe(
      [
        'staging  https://home-staging.nntin.xyz',
        '  live     ok, commit tag0000000000',
        '  health   ok (db ok)',
        '  web      ok (HTTP 200)',
        '  runs     tag v1.2.3',
        '  deploy   OK: runs tag0000 (tag v1.2.3)',
        '  result   OK',
        '',
        'not broken (see each result line)',
        '',
      ].join('\n'),
    );
  });

  it('is BROKEN (exit 4) when every probe fails, and retries in between', async () => {
    const io = captureIo();
    const checks = deps({
      ...HEALTHY,
      'https://home-staging.nntin.xyz/api/health': () => ({ status: 503, body: 'down' }),
    });
    const code = await execute(
      envStatus(() => checks),
      ['staging'],
      io,
    );
    expect(code).toBe(EXIT.broken);
    expect(io.output()).toContain('  health   FAILED: HTTP 503');
    expect(io.output()).toContain('  probes   failed 3 of 3 over 80s');
    expect(io.output()).toContain('BROKEN: staging');
    expect(checks.warnings).toHaveLength(2);
  });

  it('is BROKEN when a fresh site token still redirects to SSO', async () => {
    const io = captureIo();
    const code = await execute(
      envStatus(() =>
        deps({
          ...HEALTHY,
          'https://home-staging.nntin.xyz/api/health': () => ({
            status: 302,
            location: 'https://auth.nntin.xyz/x',
          }),
        }),
      ),
      ['staging'],
      io,
    );
    expect(code).toBe(EXIT.broken);
    expect(io.output()).toContain(
      '  auth     FAILED: home-staging.nntin.xyz still redirects to auth.nntin.xyz',
    );
  });

  it('a refused GitHub token is no answer about the environment: exit 1, not 4', async () => {
    const io = captureIo();
    const code = await execute(
      envStatus(() => deps({ ...HEALTHY, 'https://api.github.com/user': () => ({ status: 401 }) })),
      ['staging'],
      io,
    );
    expect(code).toBe(EXIT.error);
    expect(io.errors()).toMatch(/GitHub rejected the token/);
  });

  it('unexpected gh output is exit 1, not 4', async () => {
    const w = stagingWorld();
    w.runs = [{ id: 'not a run' }];
    const io = captureIo();
    const code = await execute(
      envStatus(() => deps(HEALTHY, w)),
      ['staging'],
      io,
    );
    expect(code).toBe(EXIT.error);
    expect(io.errors()).toMatch(/gh run list returned an unexpected shape: 0\.databaseId/);
  });

  it('a health answer of another shape fails the probe with the field', async () => {
    const io = captureIo();
    await execute(
      envStatus(() =>
        deps({
          ...HEALTHY,
          'https://home-staging.nntin.xyz/api/health': () => ({
            status: 200,
            body: { status: 'ok' },
          }),
        }),
      ),
      ['staging'],
      io,
    );
    expect(io.output()).toMatch(/health {3}FAILED: HTTP 200 unexpected shape: uptime/);
  });

  it('refuses an unknown environment with exit 2', async () => {
    expect(
      await execute(
        envStatus(() => deps(HEALTHY)),
        ['preview'],
        captureIo(),
      ),
    ).toBe(EXIT.usage);
  });
});
