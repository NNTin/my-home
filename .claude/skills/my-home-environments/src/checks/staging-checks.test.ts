import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { spawnToFile } from '../client/tool';
import { type ChecksDeps, type Reads, stagingChecks } from '../commands/staging-checks';
import { EXIT, execute } from '../exit';
import { captureIo } from '../testing';
import { compareFails, edgeLocationOf, runs, summaryOf } from './decide';

const SMOKE = `#!/usr/bin/env bash
echo "$*" >"$STUB_DIR/args"
echo "\${SITE_EDGE_LOCATION-unset}" >"$STUB_DIR/edge"
echo "\${CATALOG_PIECES-unset}" >"$STUB_DIR/pieces"
[[ $* != *--shard* ]] || echo "shard  mobile \${*: -1}: 2 of 7 parts: layout, views-phone"
[[ -z \${CHECK_NAMES:-} ]] || printf 'ok\\tthe view is on screen\\n' >>"$CHECK_NAMES"
echo "ok    the view is on screen"
echo "ok    nothing is drawn while idle"
echo "time  layout 12.5 s"
[[ \${STUB_SMOKE_EXIT:-0} -eq 0 ]] || echo "FAIL  the sheet opens"
exit "\${STUB_SMOKE_EXIT:-0}"
`;

const VISUAL_DIFF = `#!/usr/bin/env bash
if [[ $1 != compare ]]; then
  echo "$* jitter=\${SCREENSHOT_JITTER_MS:-0}" >>"$STUB_DIR/shoots"
  out=''
  for ((i = 1; i <= $#; i++)); do [[ \${!i} == --out ]] && { j=$((i + 1)); out=\${!j}; }; done
  mkdir -p "$out" && cp "$STUB_DIR/manifest.json" "$out/manifest.json"
  echo "time  default 30.0 s"
  exit 0
fi
cat "$STUB_DIR/table.md"
echo "compare's own note" >&2
grep -q DIFFERS "$STUB_DIR/table.md" && exit 5
exit 0
`;

function sequence(values: readonly string[]) {
  let calls = 0;
  return {
    next: () => values[Math.min(calls++, values.length - 1)] ?? '',
    count: () => calls,
  };
}

interface Stub {
  commits?: string;
  pages?: string;
  apiReleases?: string;
  pageReleases?: string;
  seeds?: string;
  smokeExit?: number;
  table?: string;
  shot?: { browser?: string; views?: Record<string, string> };
  location?: string;
  env?: Record<string, string>;
}

function world(stub: Stub) {
  const dir = mkdtempSync(path.join(tmpdir(), 'staging-checks-test-'));
  for (const name of [
    'walk-smoke.sh',
    'camera-smoke.sh',
    'compass-smoke.sh',
    'light-smoke.sh',
    'mobile-smoke.sh',
    'catalog-smoke.sh',
    'mcp.sh',
    'mcp-app-smoke.sh',
    'live-smoke.sh',
    'perf-smoke.sh',
  ]) {
    writeFileSync(path.join(dir, name), SMOKE, { mode: 0o755 });
  }
  writeFileSync(path.join(dir, 'visual-diff.sh'), VISUAL_DIFF, { mode: 0o755 });
  writeFileSync(path.join(dir, 'table.md'), stub.table ?? '');
  writeFileSync(
    path.join(dir, 'manifest.json'),
    JSON.stringify({
      env: 'staging',
      commit: 'abc',
      shotAt: '2026-12-22T12:00:00Z',
      browser: stub.shot?.browser ?? BROWSER,
      views: Object.entries(stub.shot?.views ?? { default: HASH }).map(([view, sha256]) => ({
        view,
        args: [],
        sha256,
      })),
    }),
  );
  const baseline = path.join(dir, 'baseline.json');
  writeFileSync(baseline, JSON.stringify({ browser: BROWSER, views: { default: HASH } }));
  const split = (text: string | undefined) => (text ? text.split(' ') : []);
  const commits = sequence(split(stub.commits ?? 'abc abc'));
  const pages = sequence(split(stub.pages ?? stub.commits ?? 'abc abc'));
  const apiReleases = sequence(split(stub.apiReleases));
  const pageReleases = sequence(split(stub.pageReleases));
  const seeds = sequence(split(stub.seeds ?? 'same'));
  const envs: string[] = [];
  const reads = (site: { env: string }): Reads => ({
    live: async () => {
      envs.push(site.env);
      const commit = commits.next();
      return commit === 'down' ? null : { commit, release: apiReleases.next() };
    },
    page: async (file) => {
      envs.push(site.env);
      if (file === '/release.txt') return pageReleases.next();
      const page = pages.next();
      return page === 'down' ? '' : page.replace(/\s/g, '').slice(0, 64);
    },
    dataMark: async () => {
      envs.push(site.env);
      return seeds.next();
    },
    edgeLocation: async () => stub.location ?? 'FRA',
  });
  const out = path.join(dir, 'shots');
  const summary = path.join(dir, 'summary');
  const deps: ChecksDeps = {
    reads,
    spawnToFile,
    scripts: dir,
    baseline,
    env: {
      ...process.env,
      STUB_DIR: dir,
      STUB_SMOKE_EXIT: String(stub.smokeExit ?? 0),
      STAGING_SETTLE_TRIES: '3',
      STAGING_SETTLE_SLEEP: '0',
      GITHUB_STEP_SUMMARY: summary,
      ...stub.env,
    },
    sleep: async () => {},
    clock: () => performance.now(),
  };
  const read = (file: string) => (existsSync(file) ? readFileSync(file, 'utf8') : '');
  return {
    run: async (...args: string[]) => {
      const io = captureIo();
      const code = await execute(
        stagingChecks(() => deps),
        [...args, '--out', out],
        io,
      );
      return { code, io };
    },
    summary: () => read(summary),
    args: () => read(path.join(dir, 'args')),
    edge: () => read(path.join(dir, 'edge')).trim(),
    pieces: () => read(path.join(dir, 'pieces')).trim(),
    dir,
    shoots: () => read(path.join(dir, 'shoots')),
    names: (check: string) => read(path.join(out, `${check}.names`)),
    log: (check: string) => read(path.join(out, `${check}.log`)),
    result: (check: string) => read(path.join(out, `${check}.result.json`)),
    pageCalls: () => pages.count(),
    liveCalls: () => commits.count(),
    seedCalls: () => seeds.count(),
    envs,
  };
}

const TABLE_ORBIT =
  '| View | Result | Detail |\n| --- | --- | --- |\n| default | identical | sha256 1 |\n| orbit-180 | DIFFERS | 9 pixels |\n';
const TABLE_SAME = TABLE_ORBIT.replace(
  '| orbit-180 | DIFFERS | 9 pixels |',
  '| orbit-180 | identical | sha256 2 |',
);
const BROWSER = 'chromium 159.0.8154.6';
const HASH = 'a'.repeat(64);

describe('staging-checks.sh (staging-checks.test.sh)', () => {
  it('a smoke that passes on the commit passes, with a summary of what passed and how long each part took', async () => {
    const w = world({});
    const { code, io } = await w.run('walk', 'abc');
    expect(code).toBe(EXIT.ok);
    expect(w.summary()).toContain('walk on staging at abc: passed');
    expect(w.summary()).toMatch(/^2 checks passed/m);
    expect(io.output()).toContain('nothing is drawn while idle');
    expect(w.summary()).toMatch(/^\| layout \| 12\.5 \|$/m);
    expect(w.summary()).toMatch(/^\| walk \| [0-9]+\.[0-9] \|$/m);
  });

  it('prints what the check says once, as it comes, and then the time it took', async () => {
    const w = world({ smokeExit: 1 });
    const { code, io } = await w.run('perf', 'abc', '--shard', '1/2');
    expect(code).toBe(EXIT.error);
    const said = io.output().split('\n');
    expect(said.filter((line) => line === 'ok    the view is on screen')).toHaveLength(1);
    expect(said.filter((line) => line === 'FAIL  the sheet opens')).toHaveLength(1);
    expect(said.indexOf('FAIL  the sheet opens')).toBeLessThan(
      said.findIndex((line) => /^time {2}perf\/1\/2 [0-9.]+ s$/.test(line)),
    );
    expect(io.output()).toBe(
      `edge  staging is served to this machine by Cloudflare's location FRA\n${w.log('perf')}`,
    );
  });

  it("says which of Cloudflare's locations serves this machine, and tells the check", async () => {
    const served = world({ location: 'DFW' });
    const { code, io } = await served.run('walk', 'abc');
    expect(code).toBe(0);
    expect(io.output()).toContain(
      "edge  staging is served to this machine by Cloudflare's location DFW\n",
    );
    expect(served.edge()).toBe('DFW');
  });

  it('a location that cannot be read is not known, and fails nothing', async () => {
    const unknown = world({ location: '' });
    const { code, io } = await unknown.run('walk', 'abc');
    expect(code).toBe(0);
    expect(io.output()).toContain(
      "edge  staging is served to this machine by Cloudflare's location not known\n",
    );
    expect(unknown.edge()).toBe('not known');
  });

  it("reads the location from Cloudflare's trace, and takes nothing else for one", () => {
    expect(edgeLocationOf('fl=1f1\nh=home-staging.nntin.xyz\ncolo=FRA\nhttp=http/2\n')).toBe('FRA');
    expect(edgeLocationOf('fl=1f1\r\ncolo=DFW\r\nhttp=http/2\r\n')).toBe('DFW');
    expect(edgeLocationOf('<html>colo=FRA</html>')).toBe('');
    expect(edgeLocationOf('colo=<b>x</b>\n')).toBe('');
    expect(edgeLocationOf('xcolo=FRA\n')).toBe('');
    expect(edgeLocationOf('')).toBe('');
  });

  it('a smoke that fails fails the check and is named in the summary', async () => {
    const w = world({ smokeExit: 1 });
    expect((await w.run('mobile', 'abc')).code).toBe(EXIT.error);
    expect(w.summary()).toContain('- FAIL  the sheet opens');
  });

  it('mcp runs mcp.sh check on staging, and is not sharded', async () => {
    const w = world({});
    expect((await w.run('mcp', 'abc')).code).toBe(EXIT.ok);
    expect(w.args().trim()).toBe('staging check');
    expect(w.summary()).toContain('mcp on staging at abc: passed');
    expect((await w.run('mcp', 'abc', '--shard', '1/2')).code).toBe(EXIT.usage);
  });

  it('mcp-app runs mcp-app-smoke.sh with a screenshot of its own, and is not sharded', async () => {
    const w = world({});
    expect((await w.run('mcp-app', 'abc')).code).toBe(EXIT.ok);
    expect(w.args().trim()).toMatch(/^staging --out .*\/mcp-app\.png$/);
    expect(w.summary()).toContain('mcp-app on staging at abc: passed');
    expect((await w.run('mcp-app', 'abc', '--shard', '1/2')).code).toBe(EXIT.usage);
  });

  it('the catalogue smoke is one of the checks, and not counted on another commit either', async () => {
    expect((await world({}).run('catalog', 'abc')).code).toBe(EXIT.ok);
    expect((await world({ commits: 'old old' }).run('catalog', 'abc')).code).toBe(EXIT.rejected);
  });

  it('the catalogue runs the pieces a pull request touched, named from its changed files', async () => {
    const all = world({});
    await all.run('catalog', 'abc');
    expect(all.pieces()).toBe('unset');
    const changed = path.join(all.dir, 'changed-files');
    writeFileSync(
      changed,
      'apps/web/src/catalog/furniture/bed/index.ts\npackages/shared/src/catalog/definitions/gates.ts\n',
    );
    const pr = world({ env: { CATALOG_CHANGED: changed } });
    expect((await pr.run('catalog', 'abc')).code).toBe(EXIT.ok);
    expect(pr.pieces()).toBe('furniture.bed,gate.swing');
    expect(pr.log('catalog')).toContain(
      'pieces  of 2 changed file(s), the pull request touched: furniture.bed, gate.swing',
    );
    await pr.run('walk', 'abc');
    expect(pr.pieces()).toBe('unset');
  });

  it('writes the result of the whole for the nightly: pass, fail, or not counted with its cause', async () => {
    const passed = world({});
    await passed.run('mobile', 'abc');
    expect(passed.result('mobile')).toBe('{"result":"pass","cause":""}\n');
    const failed = world({ smokeExit: 1 });
    await failed.run('mobile', 'abc');
    expect(failed.result('mobile')).toBe('{"result":"fail","cause":""}\n');
    const raced = world({ commits: 'abc new' });
    await raced.run('mobile', 'abc');
    expect(JSON.parse(raced.result('mobile'))).toEqual({
      result: 'not-counted',
      cause: 'another deploy came first: staging ran new (its page: new) after the check, not abc',
    });
    const down = world({ commits: 'down' });
    await down.run('mobile', 'abc');
    expect(JSON.parse(down.result('mobile'))).toMatchObject({
      result: 'not-counted',
      cause:
        'staging did not answer which commit it runs before the check (it said an unknown commit (its page: unknown))',
    });
  });

  it('staging on another commit before the check: not counted (6), the smoke does not run', async () => {
    const w = world({ commits: 'old old' });
    const { code, io } = await w.run('walk', 'abc');
    expect(code).toBe(EXIT.rejected);
    expect(io.output()).not.toContain('the view is on screen');
    expect(w.summary()).toContain('another deploy came first');
  });

  it('a deploy during the check: not counted (6)', async () => {
    expect((await world({ commits: 'abc new' }).run('mobile', 'abc')).code).toBe(EXIT.rejected);
  });

  it('a redeploy of the same commit with another digest, not rolled out: not counted, naming both releases', async () => {
    const w = world({
      apiReleases: '0.1.0-staging.9+aaaaaaaaaaaa',
      pageReleases: '0.1.0-staging.9+aaaaaaaaaaaa',
      env: { STAGING_RELEASE: '0.1.0-staging.9+51c71a2e5d00' },
    });
    const { code, io } = await w.run('walk', 'abc');
    expect(code).toBe(EXIT.rejected);
    expect(w.summary()).toContain(
      'release 0.1.0-staging.9+aaaaaaaaaaaa (its page: 0.1.0-staging.9+aaaaaaaaaaaa) before the check, not abc (release 0.1.0-staging.9+51c71a2e5d00)',
    );
    expect(io.output()).not.toContain('the view is on screen');
  });

  it('waits for the api and the page to roll out the release', async () => {
    const w = world({
      apiReleases: '0.1.0-staging.9+aaaaaaaaaaaa 0.1.0-staging.9+51c71a2e5d00',
      pageReleases:
        '0.1.0-staging.9+aaaaaaaaaaaa 0.1.0-staging.9+aaaaaaaaaaaa 0.1.0-staging.9+51c71a2e5d00',
      env: { STAGING_RELEASE: '0.1.0-staging.9+51c71a2e5d00', STAGING_SETTLE_TRIES: '6' },
    });
    expect((await w.run('walk', 'abc')).code).toBe(EXIT.ok);
  });

  it('a newer release during the check: not counted; without STAGING_RELEASE the release is not looked at', async () => {
    const newer = world({
      apiReleases: '0.1.0-staging.9+51c71a2e5d00',
      pageReleases: '0.1.0-staging.9+51c71a2e5d00 0.1.0-staging.9+dddddddddddd',
      env: { STAGING_RELEASE: '0.1.0-staging.9+51c71a2e5d00' },
    });
    expect((await newer.run('walk', 'abc')).code).toBe(EXIT.rejected);
    const unset = world({ apiReleases: '0.1.0-staging.1', pageReleases: '0.1.0-staging.1' });
    expect((await unset.run('walk', 'abc')).code).toBe(EXIT.ok);
  });

  it('two identical shoots that match the baseline pass; the tables and both shoots are timed in the summary', async () => {
    const w = world({ table: TABLE_SAME });
    const { code, io } = await w.run('visual-diff', 'abc');
    expect(code).toBe(EXIT.ok);
    expect(w.summary()).toMatch(/^\| default \| identical/m);
    expect(w.summary()).toMatch(/^\| first\/default \| 30\.0 \|$/m);
    expect(w.summary()).toMatch(/^\| second\/default \| 30\.0 \|$/m);
    expect(io.output()).toContain("compare's own note");
    expect(w.summary()).toMatch(/^\| default \| matches \| sha256 aaaaaaaaaaaa \|$/m);
  });

  it('orbit-180 differing between the shoots fails like any view', async () => {
    expect((await world({ table: TABLE_ORBIT }).run('visual-diff', 'abc')).code).toBe(EXIT.error);
  });

  it('identical shoots whose hash is not the baseline fail, and the summary names the line to set', async () => {
    const w = world({ table: TABLE_SAME, shot: { views: { default: 'b'.repeat(64) } } });
    expect((await w.run('visual-diff', 'abc')).code).toBe(EXIT.error);
    expect(w.summary()).toMatch(
      /^\| default \| CHANGED \| baseline aaaaaaaaaaaa, shot bbbbbbbbbbbb \|$/m,
    );
    expect(w.summary()).toContain(`"default": "${'b'.repeat(64)}",`);
  });

  it('with VISUAL_BASELINE_FILE the shots are judged by that baseline, and VISUAL_BASELINE_AT names its commit', async () => {
    const at = mkdtempSync(path.join(tmpdir(), 'baseline-at-'));
    const file = path.join(at, 'visual-baseline.json');
    writeFileSync(file, JSON.stringify({ browser: BROWSER, views: { default: 'c'.repeat(64) } }));
    const env = { VISUAL_BASELINE_FILE: file, VISUAL_BASELINE_AT: 'f'.repeat(40) };
    const w = world({ table: TABLE_SAME, env });
    expect((await w.run('visual-diff', 'abc')).code).toBe(EXIT.error);
    expect(w.summary()).toContain(`Against the baseline at \`${'f'.repeat(40)}\` (${BROWSER}):`);
    expect(w.summary()).toMatch(
      /^\| default \| CHANGED \| baseline cccccccccccc, shot aaaaaaaaaaaa \|$/m,
    );
    const matching = world({
      table: TABLE_SAME,
      shot: { views: { default: 'c'.repeat(64) } },
      env,
    });
    expect((await matching.run('visual-diff', 'abc')).code).toBe(EXIT.ok);
    const plain = world({ table: TABLE_SAME });
    await plain.run('visual-diff', 'abc');
    expect(plain.summary()).toContain(`Against the baseline (${BROWSER}):`);
  });

  it('with VISUAL_BASELINE=report a changed view is reported, not failed; the shots against each other still gate', async () => {
    const changed = { views: { default: 'b'.repeat(64) } };
    const env = { VISUAL_BASELINE: 'report' };
    const w = world({ table: TABLE_SAME, shot: changed, env });
    expect((await w.run('visual-diff', 'abc')).code).toBe(EXIT.ok);
    expect(w.summary()).toMatch(/^\| default \| CHANGED \|/m);
    expect(w.log('visual-diff')).toContain('against the baseline, reported only');
    expect(
      (await world({ table: TABLE_ORBIT, shot: changed, env }).run('visual-diff', 'abc')).code,
    ).toBe(EXIT.error);
  });

  it('a failed visual-diff names the part that failed, for the night to tell the baseline from the shots', async () => {
    const parts = async (given: Parameters<typeof world>[0]) => {
      const w = world(given);
      await w.run('visual-diff', 'abc');
      return (JSON.parse(w.result('visual-diff')) as { parts?: string[] }).parts;
    };
    const changed = { views: { default: 'b'.repeat(64) } };
    expect(await parts({ table: TABLE_SAME })).toBeUndefined();
    expect(await parts({ table: TABLE_SAME, shot: changed })).toEqual(['against the baseline']);
    expect(await parts({ table: TABLE_ORBIT })).toEqual(['shot against shot']);
    expect(await parts({ table: TABLE_ORBIT, shot: changed })).toEqual([
      'shot against shot',
      'against the baseline',
    ]);
  });

  it('a shoot in another browser is named, warned about and not failed', async () => {
    const w = world({
      table: TABLE_SAME,
      shot: { browser: 'chromium 160.0.0.1', views: { default: 'b'.repeat(64) } },
    });
    const { code, io } = await w.run('visual-diff', 'abc');
    expect(code).toBe(EXIT.ok);
    expect(w.summary()).toContain(`it is for ${BROWSER}, this shoot ran chromium 160.0.0.1`);
    expect(w.summary()).not.toContain('| CHANGED |');
    expect(io.output()).toContain('::warning::visual-diff: the baseline is for another browser');
  });

  it('any other view that differs fails; a comparison without a table fails', async () => {
    const differs =
      '| View | Result | Detail |\n| --- | --- | --- |\n| default | DIFFERS | 3 pixels |\n| orbit-180 | identical | sha256 2 |\n';
    expect((await world({ table: differs }).run('visual-diff', 'abc')).code).toBe(EXIT.error);
    expect((await world({ table: '' }).run('visual-diff', 'abc')).code).toBe(EXIT.error);
  });

  it('placements edited during the shoots: not counted (6), not failed; a smoke does not read the seed', async () => {
    const table =
      '| View | Result | Detail |\n| --- | --- | --- |\n| default | DIFFERS | 128 pixels |\n';
    const edited = world({ table, seeds: 'before moved' });
    expect((await edited.run('visual-diff', 'abc')).code).toBe(EXIT.rejected);
    expect(edited.summary()).toContain('someone edited them there');
    const smoke = world({});
    await smoke.run('walk', 'abc');
    expect(smoke.seedCalls()).toBe(0);
  });

  it('a shard passes, runs that shard, and is named in the summary with what it ran and its time', async () => {
    const w = world({});
    expect((await w.run('mobile', 'abc', '--shard', '2/4')).code).toBe(EXIT.ok);
    expect(w.args()).toContain('--shard 2/4');
    expect(w.summary()).toMatch(/^### mobile 2\/4 on staging at abc: passed$/m);
    expect(w.summary()).toMatch(/^Shard: mobile 2\/4: 2 of 7 parts: layout, views-phone$/m);
    expect(w.summary()).toMatch(/^\| mobile\/2\/4 \| /m);
    expect(w.names('mobile')).toBe('ok\tthe view is on screen\n');
    const whole = world({});
    await whole.run('mobile', 'abc');
    expect(whole.args()).not.toContain('--shard');
    expect(whole.summary()).toMatch(/^### mobile on staging at abc: passed$/m);
  });

  it('a shard during a deploy is not counted and named; a visual-diff shard shoots that shard twice', async () => {
    const deploy = world({ commits: 'abc new' });
    expect((await deploy.run('catalog', 'abc', '--shard', '1/2')).code).toBe(EXIT.rejected);
    expect(deploy.summary()).toMatch(/^### catalog 1\/2 on staging: not counted$/m);
    const table =
      '| View | Result | Detail |\n| --- | --- | --- |\n| steep | identical | sha256 1 |\n';
    const shard = world({ table });
    expect((await shard.run('visual-diff', 'abc', '--shard', '3/4')).code).toBe(EXIT.ok);
    expect(
      shard
        .shoots()
        .split('\n')
        .filter((line) => line.includes('--shard 3/4'))
        .map((line) => line.split(' ').at(-1)),
    ).toEqual(['jitter=0', 'jitter=300']);
    const edited = world({ table, seeds: 'before moved' });
    expect((await edited.run('visual-diff', 'abc', '--shard', '3/4')).code).toBe(EXIT.rejected);
    expect(edited.summary()).toMatch(/^### visual-diff 3\/4 on staging: not counted$/m);
  });

  it.each([
    ['mobile', '0/4'],
    ['mobile', '5/4'],
    ['mobile', '2'],
    ['mobile', 'a/b'],
    ['walk', '1/2'],
    ['camera', '1/2'],
    ['compass', '1/2'],
    ['live', '1/2'],
  ])('%s --shard %s is a usage error', async (check, shard) => {
    expect((await world({}).run(check, 'abc', '--shard', shard)).code).toBe(EXIT.usage);
  });

  it('camera, compass, live, light and perf run their smokes with the right arguments', async () => {
    const camera = world({});
    expect((await camera.run('camera', 'abc')).code).toBe(EXIT.ok);
    expect(camera.args()).toMatch(/--out .*\/camera\.png/);
    const compass = world({});
    expect((await compass.run('compass', 'abc')).code).toBe(EXIT.ok);
    expect(compass.args()).toMatch(/--out .*\/compass\.png/);
    const live = world({});
    expect((await live.run('live', 'abc')).code).toBe(EXIT.ok);
    expect(live.args().trim()).toBe('staging');
    expect(live.summary()).toContain('live on staging at abc: passed');
    const light = world({});
    expect((await light.run('light', 'abc', '--shard', '2/3')).code).toBe(EXIT.ok);
    expect(light.args().trim()).toBe('staging --shard 2/3');
    expect(light.summary()).toContain('light 2/3 on staging at abc: passed');
    const perf = world({});
    expect((await perf.run('perf', 'abc', '--shard', '1/2')).code).toBe(EXIT.ok);
    expect(perf.args().trim()).toBe('staging --shard 1/2');
    expect(perf.summary()).toContain('perf 1/2 on staging at abc: passed');
    const whole = world({});
    await whole.run('light', 'abc');
    expect(whole.args().trim()).toBe('staging');
    expect((await world({ smokeExit: 1 }).run('light', 'abc')).code).toBe(EXIT.error);
    expect((await world({ commits: 'abc def' }).run('light', 'abc')).code).toBe(EXIT.rejected);
  });

  it('waits for a page that still runs the commit before, then counts; the api is read each time with it', async () => {
    const w = world({ pages: 'old old abc abc' });
    expect((await w.run('walk', 'abc')).code).toBe(EXIT.ok);
    expect(w.pageCalls()).toBe(4);
    expect(w.liveCalls()).toBe(4);
    expect((await world({ pages: 'down abc abc' }).run('walk', 'abc')).code).toBe(EXIT.ok);
    expect((await world({ commits: 'old abc abc' }).run('walk', 'abc')).code).toBe(EXIT.ok);
  });

  it('a page that never runs the commit: not counted after STAGING_SETTLE_TRIES reads, naming the page', async () => {
    const w = world({ pages: 'old old old old' });
    expect((await w.run('walk', 'abc')).code).toBe(EXIT.rejected);
    expect(w.args()).toBe('');
    expect(w.pageCalls()).toBe(3);
    expect(w.summary()).toContain('its page: old) before the check, not abc');
  });

  it('an api that does not answer after the check is asked again, and counts once it answers the commit', async () => {
    const w = world({ commits: 'abc down abc' });
    expect((await w.run('walk', 'abc')).code).toBe(0);
    expect(w.liveCalls()).toBe(3);
  });

  it('an api that never answers after the check is not counted, and is not called another deploy', async () => {
    const w = world({ commits: 'abc down', env: { STAGING_SETTLE_TRIES: '3' } });
    expect((await w.run('walk', 'abc')).code).toBe(EXIT.rejected);
    expect(w.liveCalls()).toBe(4);
    expect(w.summary()).toContain('did not answer which commit it runs after the check');
    expect(w.summary()).not.toContain('another deploy');
  });

  it('another commit after the check is not counted at once, without asking again', async () => {
    const w = world({ commits: 'abc new' });
    expect((await w.run('walk', 'abc')).code).toBe(EXIT.rejected);
    expect(w.liveCalls()).toBe(2);
  });

  it('a page that changes during the check is not counted and not waited for afterwards', async () => {
    const w = world({ pages: 'abc old' });
    expect((await w.run('walk', 'abc')).code).toBe(EXIT.rejected);
    expect(w.pageCalls()).toBe(2);
    const html = world({ pages: '<!doctypehtml><html> abc', env: { STAGING_SETTLE_TRIES: '1' } });
    expect((await html.run('walk', 'abc')).code).toBe(EXIT.rejected);
  });

  it('asks staging by default, the preview only with CHECK_ENV=preview, and refuses production', async () => {
    const staging = world({});
    await staging.run('walk', 'abc');
    expect([...new Set(staging.envs)]).toEqual(['staging']);
    const preview = world({
      table: TABLE_SAME,
      env: { CHECK_ENV: 'preview', PREVIEW_HOST: 'p.example' },
    });
    expect((await preview.run('visual-diff', 'abc')).code).toBe(EXIT.ok);
    expect([...new Set(preview.envs)]).toEqual(['preview']);
    expect(
      preview
        .shoots()
        .split('\n')
        .filter(Boolean)
        .every((line) => line.startsWith('preview shoot')),
    ).toBe(true);
    expect(preview.summary()).toContain('visual-diff on preview at abc: passed');
    expect((await world({ env: { CHECK_ENV: 'production' } }).run('walk', 'abc')).code).toBe(
      EXIT.usage,
    );
  });

  it('an unknown check is a usage error', async () => {
    expect((await world({}).run('gallery', 'abc')).code).toBe(EXIT.usage);
  });
});

describe('the staging-checks decisions', () => {
  it('runs needs the api and the page on the commit, and the release when one is asked for', () => {
    const seen = { commit: 'abc', page: 'abc', apiRelease: 'r1', pageRelease: 'r2' };
    expect(runs(seen, 'abc', '')).toBe(true);
    expect(runs(seen, 'abc', 'r1')).toBe(false);
    expect(runs({ ...seen, page: '' }, 'abc', '')).toBe(false);
  });

  it('compareFails reads the table', () => {
    expect(compareFails(TABLE_SAME)).toBe(false);
    expect(compareFails(TABLE_ORBIT)).toBe(true);
    expect(compareFails(TABLE_ORBIT.replace('| orbit-180 |', '| orbit-180-beautiful |'))).toBe(
      true,
    );
    expect(compareFails('')).toBe(true);
  });

  it('summaryOf counts ok lines and lists failures, limits reported over and skips', () => {
    const text = summaryOf({
      at: { name: 'walk', where: 'staging', commit: 'abcdef0123', release: '' },
      passed: false,
      log: 'ok    a\nFAIL  b\nover  d\nskip  c\ntime  walk 1.0 s\n',
      compare: null,
    });
    expect(text).toBe(
      '### walk on staging at abcdef0: FAILED\n\n1 checks passed.\n\n- FAIL  b\n- over  d\n- skip  c\n\n<details><summary>Time per part</summary>\n\n| Part | Seconds |\n| --- | --- |\n| walk | 1.0 |\n\n</details>\n\n',
    );
  });

  it('summaryOf tables the counted budgets, a missed one in bold, and the timed medians', () => {
    const text = summaryOf({
      at: { name: 'perf', where: 'preview', commit: 'abcdef0123', release: '' },
      passed: false,
      log: [
        'ok    on a phone: samples per pixel of a fast frame, exactly as budgeted',
        'count  on a phone: samples per pixel of a fast frame\t0\t0',
        'count  on a desktop: samples per pixel of a fast frame\t4\t0',
        'timed  on a phone: from an input to a settled view\t412 ms\t380 412 450',
      ].join('\n'),
      compare: null,
    });
    expect(text).toContain(
      '| Counted | Measured | Budget |\n| --- | --- | --- |\n| on a phone: samples per pixel of a fast frame | 0 | 0 |\n| on a desktop: samples per pixel of a fast frame | **4** | 0 |\n',
    );
    expect(text).toContain(
      '| Timed, reported only | Median | Samples, ms |\n| --- | --- | --- |\n| on a phone: from an input to a settled view | 412 ms | 380 412 450 |\n',
    );
  });
});
