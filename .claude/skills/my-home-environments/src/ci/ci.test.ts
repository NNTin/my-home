import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { baseOf, decide, documentation, judge, pullRequestOf } from '../client/docs-only';
import {
  chartRelease,
  type CiDeps,
  stagingChecksResult,
  visualDiffShards,
  waitForRelease,
} from '../commands/ci';
import { EXIT, execute } from '../exit';
import { fakeGh, captureIo, fakeFetch } from '../testing';

function readOr(file: string): string {
  return existsSync(file) ? readFileSync(file, 'utf8') : '';
}

function ciDeps(overrides: Partial<CiDeps> = {}): CiDeps {
  return {
    env: {},
    gh: fakeGh(() => new Error('no gh')).gh,
    fetch: fakeFetch(() => 'network-error').fetch,
    sleep: async () => {},
    stdin: async () => '',
    ...overrides,
  };
}

async function run(command: ReturnType<typeof chartRelease>, args: string[]) {
  const io = captureIo();
  const code = await execute(command, args, io);
  return { code, io };
}

describe('chart-release.sh (chart-release.test.sh)', () => {
  const pushed =
    'Pushed: ghcr.io/nntin/charts/my-home:0.1.0-staging.595\nDigest: sha256:51c71a2e5d00de2ef202e1b87f3b30902f4bdacbbe74b9d42a81cccd0fb99ebf';
  const other =
    'Pushed: ghcr.io/nntin/charts/my-home:0.1.0-staging.595\nDigest: sha256:fec48a24474d1a3e1617c1a1c6cba5d63e78ccd4e713a9d01ceb4d8fcb7fe91e';
  const release = (stdin: string) =>
    run(
      chartRelease(() => ciDeps({ stdin: async () => stdin })),
      ['0.1.0-staging.595'],
    );

  it('is the version and the first 12 digits of the digest; the same version pushed again has another', async () => {
    expect((await release(pushed)).io.output()).toBe('0.1.0-staging.595+51c71a2e5d00\n');
    expect((await release(other)).io.output()).toBe('0.1.0-staging.595+fec48a24474d\n');
  });

  it.each([['Pushed: ghcr.io/nntin/charts/my-home:0.1.0-staging.595'], ['Digest: sha256:xyz']])(
    'an output without a sha256 digest fails: %s',
    async (stdin) => {
      const { code, io } = await release(stdin);
      expect(code).toBe(EXIT.error);
      expect(io.output()).toContain('::error::helm push printed no chart digest');
    },
  );

  it('no argument is a usage error; --help says what it prints', async () => {
    expect(
      (
        await run(
          chartRelease(() => ciDeps()),
          [],
        )
      ).code,
    ).toBe(EXIT.usage);
    expect(
      (
        await run(
          chartRelease(() => ciDeps()),
          ['--help'],
        )
      ).io.output(),
    ).toContain('first 12 hex digits');
  });
});

describe('wait-for-release.sh (wait-for-release.test.sh)', () => {
  const RELEASE = '0.1.0-staging.9+51c71a2e5d00';

  function waiting(answers: string[]) {
    let reads = 0;
    const fetch = fakeFetch((url) => {
      if (url !== 'https://env.example/api/health/live') throw new Error(url);
      const answer = answers[Math.min(reads++, answers.length - 1)] ?? '';
      if (answer === 'down') return { status: 503, body: 'down' };
      const [commit, release, render] = answer.split('/');
      return {
        status: 200,
        body: {
          status: 'ok',
          uptime: 1,
          commit,
          ...(release ? { release } : {}),
          ...(render ? { render } : {}),
        },
      };
    }).fetch;
    const command = waitForRelease(() =>
      ciDeps({ fetch, env: { WAIT_TRIES: '5', WAIT_SLEEP: '0' } }),
    );
    return { run: () => run(command, ['env.example', 'abc', RELEASE]), reads: () => reads };
  }

  it('a rollout that is there passes at once, after one read, and says what runs', async () => {
    const w = waiting([`abc/${RELEASE}`]);
    const { code, io } = await w.run();
    expect([code, w.reads()]).toEqual([EXIT.ok, 1]);
    expect(io.output()).toContain(`https://env.example runs abc as release ${RELEASE}`);
  });

  it('the commit it already runs, or the same version with another digest, is waited for until the release comes', async () => {
    const w = waiting([
      'abc/0.1.0-staging.9+aaaaaaaaaaaa',
      'abc/0.1.0-staging.9+aaaaaaaaaaaa',
      `abc/${RELEASE}`,
    ]);
    expect((await w.run()).code).toBe(EXIT.ok);
    expect(w.reads()).toBe(3);
  });

  it('a release whose render service is still starting is waited for, and passes once it is ready', async () => {
    const w = waiting([
      `abc/${RELEASE}/starting`,
      `abc/${RELEASE}/starting`,
      `abc/${RELEASE}/ready`,
    ]);
    const { code, io } = await w.run();
    expect([code, w.reads()]).toEqual([EXIT.ok, 3]);
    expect(io.output()).toContain(
      `attempt 2: https://env.example runs abc as release ${RELEASE}, waiting for its render service to start`,
    );
  });

  it('a render service that never starts fails the wait, naming it', async () => {
    const w = waiting([`abc/${RELEASE}/starting`]);
    const { code, io } = await w.run();
    expect([code, w.reads()]).toEqual([EXIT.error, 5]);
    expect(io.output()).toContain('with its render service, within');
  });

  it('another commit and an answer that fails are waited for', async () => {
    expect(
      (await waiting(['old/0.1.0-staging.8+bbbbbbbbbbbb', 'down', `abc/${RELEASE}`]).run()).code,
    ).toBe(EXIT.ok);
  });

  it('an api that states no release is not a rollout: it fails after every try, naming the release', async () => {
    const w = waiting(['abc']);
    const { code, io } = await w.run();
    expect([code, w.reads()]).toEqual([EXIT.error, 5]);
    expect(io.output()).toContain(`did not roll out release ${RELEASE} of abc`);
  });

  it('a first read that is right passes, whatever comes after; another commit with the release is not it', async () => {
    expect(
      (await waiting([`abc/${RELEASE}`, 'abc/0.1.0-staging.10+cccccccccccc']).run()).code,
    ).toBe(EXIT.ok);
    expect((await waiting([`other/${RELEASE}`]).run()).code).toBe(EXIT.error);
  });

  it('two arguments are a usage error; --help says what it waits for', async () => {
    expect(
      (
        await run(
          waitForRelease(() => ciDeps()),
          ['a', 'b'],
        )
      ).code,
    ).toBe(EXIT.usage);
    expect(
      (
        await run(
          waitForRelease(() => ciDeps()),
          ['--help'],
        )
      ).io.output(),
    ).toContain('states both');
  });
});

describe('visual-diff-shards.sh (visual-diff-shards.test.sh)', () => {
  const artifact = (name: string, expired = false) => ({ name, expired });
  const shard = (n: number, expired = false) =>
    artifact(`visual-diff-abc123-shard-${n}-of-4`, expired);

  async function shards(artifacts: unknown, attempt?: string) {
    const dir = mkdtempSync(path.join(tmpdir(), 'shards-'));
    const output = path.join(dir, 'output');
    const gh = fakeGh((args) => {
      if (artifacts === 'error') return new Error('gh failed');
      expect(args.slice(0, 2)).toEqual(['api', 'repos/o/r/actions/runs/42/artifacts?per_page=100']);
      expect(args.slice(2)).toEqual(['--paginate', '--slurp']);
      return [{ total_count: 1, artifacts }];
    }).gh;
    const env = {
      GITHUB_OUTPUT: output,
      GITHUB_REPOSITORY: 'o/r',
      RUN_ID: '42',
      REVISION: 'abc123',
      ...(attempt ? { RUN_ATTEMPT: attempt } : {}),
    };
    const result = await run(
      visualDiffShards(() => ciDeps({ gh, env })),
      [],
    );
    return { ...result, written: readOr(output) };
  }

  it('shards present in the first attempt: merges, exit 0', async () => {
    const { code, written } = await shards([shard(1), shard(2), artifact('other-thing')], '1');
    expect([code, written]).toEqual([EXIT.ok, 'merge=true\nname=visual-diff-abc123\n']);
  });

  it('a rerun that uploaded one shard merges it under the attempt name', async () => {
    expect((await shards([shard(3)], '2')).written).toBe(
      'merge=true\nname=visual-diff-abc123-attempt-2\n',
    );
  });

  it('nothing to merge when the shards were merged and deleted, are expired, or are another commit', async () => {
    const merged = await shards([artifact('visual-diff-abc123'), artifact('docker.build')], '2');
    expect([merged.code, merged.written]).toEqual([
      EXIT.ok,
      'merge=false\nname=visual-diff-abc123-attempt-2\n',
    ]);
    expect((await shards([shard(1, true)], '2')).written).toBe(
      'merge=false\nname=visual-diff-abc123-attempt-2\n',
    );
    expect((await shards([artifact('visual-diff-other-shard-1-of-4')])).written).toBe(
      'merge=false\nname=visual-diff-abc123\n',
    );
  });

  it('artifacts that cannot be listed fail with an error naming the run', async () => {
    const { code, io } = await shards('error', '1');
    expect(code).toBe(EXIT.error);
    expect(io.output()).toContain('::error::the artifacts of run 42 could not be listed');
  });

  it('a changed gh answer fails with the field', async () => {
    const gh = fakeGh(() => [{ artifacts: [{ name: 1 }] }]).gh;
    const { code, io } = await run(
      visualDiffShards(() =>
        ciDeps({ gh, env: { REVISION: 'abc123', RUN_ID: '42', GITHUB_REPOSITORY: 'o/r' } }),
      ),
      [],
    );
    expect(code).toBe(EXIT.error);
    expect(io.errors()).toMatch(/0\.artifacts\.0\.name/);
  });

  it('--help says what it writes', async () => {
    expect(
      (
        await run(
          visualDiffShards(() => ciDeps()),
          ['--help'],
        )
      ).io.output(),
    ).toContain('merge=true');
  });
});

describe('staging-checks-result.sh (staging-checks-result.test.sh)', () => {
  let ids = 0;
  const job = (name: string, conclusion: string | null) => ({
    id: ++ids,
    name,
    conclusion,
    html_url: `https://github.com/o/r/actions/runs/42/job/${ids}`,
  });
  const passedJobs = {
    jobs: [
      job('environment-checks / staging-checks (walk)', 'success'),
      job('environment-checks / staging-checks (mobile 1/4)', 'success'),
      job('environment-checks / staging-checks-result', null),
      job('check', 'success'),
    ],
  };

  async function verdict(env: Record<string, string> = {}, jobs: unknown = passedJobs) {
    const dir = mkdtempSync(path.join(tmpdir(), 'result-'));
    const summary = path.join(dir, 'summary');
    const gh = fakeGh((args) => {
      if (jobs === 'error') return new Error('gh failed');
      expect(args[1]).toBe('repos/o/r/actions/runs/42/jobs?filter=latest&per_page=100');
      return jobs;
    }).gh;
    const base = {
      GITHUB_STEP_SUMMARY: summary,
      GITHUB_REPOSITORY: 'o/r',
      RUN_ID: '42',
      CHANNEL: 'staging',
      PUBLISH: 'success',
      DEPLOY: 'success',
      CHECKS: 'success',
      FORK: 'false',
      TOKEN_SET: 'true',
    };
    const { code, io } = await run(
      stagingChecksResult(() => ciDeps({ gh, env: { ...base, ...env } })),
      [],
    );
    const text = readOr(summary);
    return { code, io, summary: text, first: text.split('\n')[0] };
  }

  it('every shard passed: passes, with a table of the staging-checks jobs only', async () => {
    const r = await verdict();
    expect([r.code, r.first]).toEqual([EXIT.ok, '### Browser checks on staging: passed']);
    expect(r.summary).toMatch(/^2 jobs:/m);
    expect(r.summary).toContain('| staging-checks (mobile 1/4) | success |');
    expect(r.summary).not.toMatch(/staging-checks-result|^\| check /m);
  });

  it('a failed shard fails, says FAILED first and names it', async () => {
    const r = await verdict(
      { CHECKS: 'failure' },
      {
        jobs: [
          job('staging-checks (walk)', 'success'),
          job('staging-checks (catalog 2/2)', 'failure'),
        ],
      },
    );
    expect([r.code, r.first]).toEqual([EXIT.error, '### Browser checks on staging: FAILED']);
    expect(r.summary).toContain('| staging-checks (catalog 2/2) | failure |');
  });

  it('a shard skipped though staging was deployed fails, whatever the matrix says', async () => {
    const r = await verdict(
      {},
      {
        jobs: [
          job('staging-checks (walk)', 'success'),
          job('staging-checks (visual-diff 3/4)', 'skipped'),
        ],
      },
    );
    expect(r.code).toBe(EXIT.error);
    expect(r.summary).toContain('| staging-checks (visual-diff 3/4) | skipped |');
  });

  it('cancelled checks, no staging-checks job and jobs that cannot be listed fail', async () => {
    expect((await verdict({ CHECKS: 'cancelled' })).code).toBe(EXIT.error);
    expect((await verdict({}, { jobs: [] })).code).toBe(EXIT.error);
    const unlisted = await verdict({}, 'error');
    expect(unlisted.code).toBe(EXIT.error);
    expect(unlisted.summary).toContain('could not be listed');
  });

  it('a deploy that did not happen fails, saying so; publish skipped fails too', async () => {
    const r = await verdict({ DEPLOY: 'failure', CHECKS: 'skipped' });
    expect([r.code, r.first]).toEqual([
      EXIT.error,
      '### Browser checks on staging: not run, the deploy did not happen',
    ]);
    expect((await verdict({ PUBLISH: 'skipped', DEPLOY: 'skipped', CHECKS: 'skipped' })).code).toBe(
      EXIT.error,
    );
  });

  it("a pull request passes without a deploy: develop's run checks it after the merge", async () => {
    const r = await verdict({
      PULL_REQUEST: 'true',
      PUBLISH: 'skipped',
      DEPLOY: 'skipped',
      CHECKS: 'skipped',
      CHANNEL: 'staging',
    });
    expect([r.code, r.first]).toEqual([
      EXIT.ok,
      '### browser checks skipped: a pull request runs none',
    ]);
    expect(r.summary).toContain("develop's run checks it on its preview");
  });

  it("a fork's pull request and a push to main pass without running", async () => {
    const fork = await verdict({
      FORK: 'true',
      PUBLISH: 'skipped',
      DEPLOY: 'skipped',
      CHECKS: 'skipped',
      CHANNEL: '',
    });
    expect([fork.code, fork.first]).toEqual([EXIT.ok, '### Browser checks on staging: not run']);
    const main = await verdict({ CHANNEL: 'main', CHECKS: 'skipped' });
    expect(main.code).toBe(EXIT.ok);
    expect(main.summary).toContain("the browser checks ran on develop's preview of this commit");
  });

  it('on the preview: passes when every shard passed; fails without the Cloudflare token, saying where to read how', async () => {
    const passed = await verdict({ WHERE: 'preview', CLOUDFLARE_SET: 'true' });
    expect([passed.code, passed.first]).toEqual([
      EXIT.ok,
      '### Browser checks on the preview: passed',
    ]);
    const unset = await verdict({ WHERE: 'preview', CLOUDFLARE_SET: 'false' });
    expect([unset.code, unset.first]).toEqual([
      EXIT.error,
      '### Browser checks on the preview: FAILED, the secret CLOUDFLARE_API_TOKEN is not set',
    ]);
    expect(unset.summary).toContain('§ The preview of develop');
    expect(
      (
        await verdict({
          WHERE: 'preview',
          CLOUDFLARE_SET: 'false',
          TOKEN_SET: 'false',
          DEPENDABOT: 'true',
        })
      ).code,
    ).toBe(EXIT.ok);
    const down = await verdict({
      WHERE: 'preview',
      CLOUDFLARE_SET: 'true',
      DEPLOY: 'failure',
      CHECKS: 'failure',
    });
    expect(down.first).toBe(
      '### Browser checks on the preview: not run, the deploy did not happen',
    );
  });

  it('without the token a pull request of ours fails, as an error naming where to set it', async () => {
    const r = await verdict({ TOKEN_SET: 'false' });
    expect([r.code, r.first]).toEqual([
      EXIT.error,
      '### Browser checks on staging: FAILED, the secret NNTIN_BOT_TOKEN is not set',
    ]);
    expect(r.summary).toContain('§ The secret NNTIN_BOT_TOKEN');
    expect(r.io.output()).toContain(
      '::error::browser checks on staging: FAILED, the secret NNTIN_BOT_TOKEN is not set',
    );
  });

  it("Dependabot's pull request gets no secrets: skipped, not passed; with the token it is checked like any other", async () => {
    const skipped = await verdict({ TOKEN_SET: 'false', DEPENDABOT: 'true' });
    expect([skipped.code, skipped.first]).toEqual([
      EXIT.ok,
      "### Browser checks on staging: skipped, Dependabot's pull requests get no secrets",
    ]);
    expect((await verdict({ TOKEN_SET: 'true', DEPENDABOT: 'true' })).first).toBe(
      '### Browser checks on staging: passed',
    );
    expect(
      (
        await verdict({
          TOKEN_SET: 'false',
          FORK: 'true',
          PUBLISH: 'skipped',
          DEPLOY: 'skipped',
          CHECKS: 'skipped',
          CHANNEL: '',
        })
      ).code,
    ).toBe(EXIT.ok);
  });

  it('documentation only passes, lists the files and never says passed', async () => {
    const r = await verdict({
      DOCS_ONLY: 'true',
      DOCS_FILES: 'docs/deployment.md\nAGENTS.md',
      PUBLISH: 'skipped',
      DEPLOY: 'skipped',
      CHECKS: 'skipped',
      CHANNEL: '',
    });
    expect([r.code, r.first]).toEqual([
      EXIT.ok,
      '### browser checks skipped: this pull request changes documentation only',
    ]);
    expect(r.summary).toContain('- AGENTS.md');
    expect(r.summary).toContain('- docs/deployment.md');
    expect(r.summary.toLowerCase()).not.toContain('passed');
    expect((await verdict({ DOCS_ONLY: 'false' })).first).toBe(
      '### Browser checks on staging: passed',
    );
    expect(
      (await verdict({ DOCS_ONLY: '', PUBLISH: 'skipped', DEPLOY: 'skipped', CHECKS: 'skipped' }))
        .code,
    ).toBe(EXIT.error);
  });

  it('a pull request below the top of its stack passes, says why and never says passed', async () => {
    const note = 'pull request 2 of 4 in stack 676: its browser checks run on the top pull request';
    const r = await verdict({
      STACK_NOTE: note,
      PUBLISH: 'skipped',
      DEPLOY: 'skipped',
      CHECKS: 'skipped',
      CHANNEL: '',
    });
    expect([r.code, r.first]).toEqual([EXIT.ok, `### browser checks skipped: ${note}`]);
    expect(r.summary).toContain("the top pull request's run checks this change");
    expect(r.summary.toLowerCase()).not.toContain('passed');
    expect(
      (await verdict({ STACK_NOTE: '', PUBLISH: 'skipped', DEPLOY: 'skipped', CHECKS: 'skipped' }))
        .code,
    ).toBe(EXIT.error);
  });
});

describe('docs-only (docs-only.test.sh)', () => {
  const skips = (...paths: string[]) => judge(paths.join('\n')).docsOnly;

  it.each([
    [['docs/deployment.md']],
    [['docs/design/hud/notes.md', 'docs/design/hud/mock-phone.jpg']],
    [['AGENTS.md', 'README.md', 'CLAUDE.md']],
    [['.claude/skills/my-home-environments/SKILL.md']],
    [['.claude/skills/my-home-photo-modelling/references/measuring.md']],
    [['packages/sakuga-vfx/AGENTS.md']],
  ])('%j is documentation only', (paths) => {
    expect(skips(...paths)).toBe(true);
  });

  it.each([
    [['docs/deployment.md', 'apps/web/src/main.tsx']],
    [['apps/web/src/main.tsx']],
    [['.claude/skills/my-home-environments/scripts/notes.md']],
    [['.claude/skills/my-home-environments/tests/README.md']],
    [['.claude/skills/my-home-environments/src/notes.md']],
    [['.claude/skills/my-home-environments/scripts/staging-checks.sh']],
    [['apps/web/src/finishes/ASSETS.md']],
    [['packages/sakuga-vfx/button/README.md']],
    [['data/homes/home.seed.json']],
    [['.github/workflows/ci.yml']],
    [['charts/my-home/values.yaml']],
    [['package.json']],
    [['apps/web/public/icons/icon-192.png']],
    [[]],
    [['', ' ']],
  ])('%j runs everything', (paths) => {
    expect(skips(...paths)).toBe(false);
  });

  it('names the file that is not documentation', () => {
    expect(judge('docs/a.md\napps/x.ts\n').lines.at(-1)).toBe('not docs-only: apps/x.ts');
    expect(documentation('docs/a.md')).toBe(true);
  });

  it('compares a branch with its merge base, every commit, renames and deletions counted', () => {
    const repo = mkdtempSync(path.join(tmpdir(), 'docs-only-'));
    const g = (...args: string[]) =>
      execFileSync(
        'git',
        [
          '-C',
          repo,
          '-c',
          'user.name=t',
          '-c',
          'user.email=t@t',
          '-c',
          'commit.gpgsign=false',
          ...args,
        ],
        {
          stdio: 'pipe',
        },
      );
    g('init', '-q', '-b', 'main');
    mkdirSync(path.join(repo, 'docs'));
    mkdirSync(path.join(repo, 'apps'));
    writeFileSync(path.join(repo, 'docs/a.md'), 'a\n');
    writeFileSync(path.join(repo, 'apps/x.ts'), 'x\n');
    writeFileSync(path.join(repo, 'apps/y.ts'), 'y\n');
    g('add', '-A');
    g('commit', '-qm', 'base');
    const verdictOf = (base: string, head: string) => {
      const result = decide([base, head], () => '', repo);
      return typeof result === 'string' ? result : result.docsOnly;
    };
    g('checkout', '-qb', 'docs');
    writeFileSync(path.join(repo, 'docs/a.md'), 'a\nb\n');
    g('commit', '-qam', 'one');
    writeFileSync(path.join(repo, 'README.md'), 'c\n');
    g('add', '-A');
    g('commit', '-qm', 'two');
    expect(verdictOf('main', 'docs')).toBe(true);
    g('checkout', '-qb', 'then-code');
    writeFileSync(path.join(repo, 'apps/x.ts'), 'x\nz\n');
    g('commit', '-qam', 'code');
    writeFileSync(path.join(repo, 'docs/a.md'), 'a\nb\nd\n');
    g('commit', '-qam', 'docs again');
    expect(verdictOf('main', 'then-code')).toBe(false);
    g('checkout', '-q', 'main');
    g('checkout', '-qb', 'rename');
    g('mv', 'apps/y.ts', 'docs/y.md');
    g('commit', '-qm', 'rename');
    expect(verdictOf('main', 'rename')).toBe(false);
    g('checkout', '-q', 'main');
    g('checkout', '-qb', 'delete');
    g('rm', '-q', 'apps/x.ts');
    g('commit', '-qm', 'delete');
    expect(verdictOf('main', 'delete')).toBe(false);
    g('checkout', '-q', 'main');
    g('checkout', '-qb', 'nothing');
    expect(verdictOf('main', 'nothing')).toBe(false);
    g('checkout', '-q', 'main');
    writeFileSync(path.join(repo, 'apps/x.ts'), 'x\ne\n');
    g('commit', '-qam', 'main moves on');
    expect(verdictOf('main', 'docs')).toBe(true);
    expect(verdictOf('no-such-ref', 'docs')).toBe(false);
  });

  describe('a pull request event (--event): the top of a stack is judged over the whole stack', () => {
    const repo = mkdtempSync(path.join(tmpdir(), 'docs-only-stack-'));
    const g = (...args: string[]) =>
      execFileSync(
        'git',
        [
          '-C',
          repo,
          '-c',
          'user.name=t',
          '-c',
          'user.email=t@t',
          '-c',
          'commit.gpgsign=false',
          ...args,
        ],
        { encoding: 'utf8', stdio: 'pipe' },
      ).trim();
    const commit = (file: string, text: string) => {
      mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
      writeFileSync(path.join(repo, file), text);
      g('add', '-A');
      g('commit', '-qm', file);
      return g('rev-parse', 'HEAD');
    };
    g('init', '-q', '-b', 'main');
    const main = commit('docs/a.md', 'a\n');
    g('checkout', '-qb', 'code');
    const code = commit('apps/x.ts', 'x\n');
    g('checkout', '-qb', 'docs-on-code');
    const docsOnCode = commit('docs/b.md', 'b\n');
    g('checkout', '-q', main);
    g('checkout', '-qb', 'docs-1');
    const docs1 = commit('README.md', 'r\n');
    g('checkout', '-qb', 'docs-2');
    const docs2 = commit('docs/c.md', 'c\n');
    g('update-ref', 'refs/remotes/origin/main', main);
    let events = 0;
    const event = (pullRequest: object) => {
      const file = path.join(repo, '..', `${path.basename(repo)}-event-${(events += 1)}.json`);
      writeFileSync(
        file,
        JSON.stringify({ pull_request: pullRequest, repository: { default_branch: 'main' } }),
      );
      const result = decide(['--event', file], () => '', repo);
      return typeof result === 'string' ? result : result.docsOnly;
    };
    const stack = (position: number, size: number) => ({
      number: 676,
      position,
      size,
      base: { ref: 'main', sha: main },
    });

    it('runs everything on the top whose own layer is documentation only but a layer below is not', () => {
      const top = {
        base: { ref: 'code', sha: code },
        head: { sha: docsOnCode },
        stack: stack(2, 2),
      };
      expect(baseOf(pullRequestOf({ pull_request: top }))).toBe(main);
      expect(event(top)).toBe(false);
    });

    it('runs everything on a stackless run whose base is a code branch, like the first run of a stack before its link', () => {
      const first = { base: { ref: 'code', sha: code }, head: { sha: docsOnCode } };
      expect(
        baseOf(pullRequestOf({ pull_request: first, repository: { default_branch: 'main' } })),
      ).toBe('origin/main');
      expect(event(first)).toBe(false);
      expect(event({ ...first, stack: null })).toBe(false);
    });

    it('skips a lone documentation-only pull request on main, as before', () => {
      const lone = { base: { ref: 'main', sha: main }, head: { sha: docs1 } };
      expect(
        baseOf(pullRequestOf({ pull_request: lone, repository: { default_branch: 'main' } })),
      ).toBe(main);
      expect(event(lone)).toBe(true);
      expect(event({ ...lone, stack: null })).toBe(true);
    });

    it('keeps a pull request below the top judged by its own layer', () => {
      const middle = {
        base: { ref: 'code', sha: code },
        head: { sha: docsOnCode },
        stack: stack(2, 3),
      };
      expect(baseOf(pullRequestOf({ pull_request: middle }))).toBe(code);
      expect(event(middle)).toBe(true);
    });

    it('skips the top of a stack that is documentation only throughout: its merge brings only documentation', () => {
      expect(
        event({ base: { ref: 'docs-1', sha: docs1 }, head: { sha: docs2 }, stack: stack(2, 2) }),
      ).toBe(true);
      expect(event({ base: { ref: 'docs-1', sha: docs1 }, head: { sha: docs2 } })).toBe(true);
    });

    it('runs everything on an event it cannot read', () => {
      expect(event({ head: { sha: docs1 } })).toBe(false);
      expect(event({ base: { ref: 'docs-1' }, head: { sha: docs2 } })).toBe(false);
      expect(
        event({ base: { sha: docs1 }, head: { sha: docs2 }, stack: { position: 2, size: 2 } }),
      ).toBe(false);
      expect(decide(['--event', path.join(repo, 'no-such.json')], () => '', repo)).toMatchObject({
        docsOnly: false,
      });
      expect(decide(['--event'], () => '')).toBe('usage');
      expect(decide(['--event', 'a', 'b'], () => '')).toBe('usage');
    });
  });

  it('no argument, or a stray option, is a usage error that runs everything', () => {
    expect(decide([], () => '')).toBe('usage');
    expect(decide(['--files', 'x'], () => '')).toBe('usage');
    expect(decide(['--help'], () => '')).toBe('help');
  });
});
