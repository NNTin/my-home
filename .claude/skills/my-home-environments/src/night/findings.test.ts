import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { GhRunner } from '../client/gh';
import { night, type NightDeps } from '../commands/night';
import { NIGHT_SCRIPTS } from '../commands/night-lane';
import { EXIT, execute } from '../exit';
import { captureIo } from '../testing';
import {
  type Job,
  type Lane,
  lateFindings,
  NightVerdict,
  propertiesLane,
  type Row,
  rowsOf,
  summaryOf,
  tableOf,
  verdictOf,
} from './decide';
import {
  counterexampleOf,
  type Finding,
  FindingsConfig,
  findingKey,
  findingText,
  HOME_TEXT,
  homeText,
  issueFor,
  issueTitle,
  openFindings,
  type PackageRun,
  readNight,
  type VitestReport,
  withoutHomeText,
} from './findings';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../../../..');
const ROOT = '/work/my-home';
const NOW = new Date('2026-12-23T01:30:00Z');
const daysAgo = (days: number, ms = 0) =>
  new Date(NOW.getTime() - days * 86_400_000 - ms).toISOString();

const failure = (seed: number, at: string, counterexample: string, runs = 905, shrunk = 12) =>
  `Error: Property failed after ${runs} tests\n{ seed: ${seed}, path: "${at}", endOnFailure: true }\nCounterexample: ${counterexample}\nShrunk ${shrunk} time(s)\n\nHint: Enable verbose mode in order to have the list of all failing values encountered during the run\n    at buildError (file:///work/node_modules/fast-check/lib/fast-check.js:2462:9)`;
const WALLS = failure(1241333394, '904:1:0', '[{"id":"wall-7","start":[0,0],"end":[3.2,0]}]');
const TIMEOUT = 'Error: Test timed out in 150000ms.\n    at file:///work/x.ts:1:1';

const test = (title: string, messages: string[] = [], ancestors = ['the wall faces']) => ({
  ancestorTitles: ancestors,
  title,
  status: messages.length ? 'failed' : 'passed',
  failureMessages: messages,
});
const report = (
  dir: string,
  tests: ReturnType<typeof test>[],
  file = 'src/builder/faces.property.test.ts',
): VitestReport => ({
  testResults: [
    {
      name: `${ROOT}/${dir}/${file}`,
      status: tests.some(({ status }) => status === 'failed') ? 'failed' : 'passed',
      message: '',
      assertionResults: tests,
    },
  ],
});
const failed = (name: string, given: VitestReport | null): PackageRun => ({
  name,
  status: 'failure',
  message: 'command failed with exit code 1',
  report: given,
});

describe('the key of a finding', () => {
  it('is the package without its scope and the test’s name, and the issue’s title is that key', () => {
    const key = findingKey('@my-home/web', 'the wall faces › cover every wall once');
    expect(key).toBe('web: the wall faces › cover every wall once');
    expect(issueTitle(key)).toBe('[property] web: the wall faces › cover every wall once');
    expect(findingKey('unscoped', 't')).toBe('unscoped: t');
  });

  it('keeps one line of at most 240 characters, the same for the same name', () => {
    const long = findingKey('@my-home/shared', `a\n  name ${'x'.repeat(400)}`);
    expect(issueTitle(long)).toHaveLength(240);
    expect(issueTitle(long)).toBe(issueTitle(long));
    expect(issueTitle(long)).toContain('shared: a name xxx');
  });
});

describe('a comment on the open issue, or a new one', () => {
  const title = issueTitle('web: the wall faces › cover every wall once');
  const issue = (number: number, given: string) => ({ number, title: given, url: `u/${number}` });

  it('updates the open issue with exactly that title, the oldest of several', () => {
    expect(issueFor(title, [issue(9, title), issue(4, title), issue(2, 'other')])?.number).toBe(4);
  });

  it('creates one when no open issue has that title: another property, a longer name, another kind', () => {
    expect(issueFor(title, [])).toBeNull();
    expect(
      issueFor(title, [
        issue(1, `${title} twice`),
        issue(2, '[property] shared: the wall faces › cover every wall once'),
        issue(3, '[nightly] properties: the wall faces'),
      ]),
    ).toBeNull();
  });
});

describe('the counterexample fast-check prints', () => {
  it('gives the seed, the path, the cases, the shrinks and the shrunk input', () => {
    expect(counterexampleOf(WALLS)).toEqual({
      seed: 1241333394,
      path: '904:1:0',
      runs: 905,
      shrunk: 12,
      counterexample: '[{"id":"wall-7","start":[0,0],"end":[3.2,0]}]',
    });
    expect(counterexampleOf(failure(-7, '0', '["a\nb"]', 1, 0))).toMatchObject({
      seed: -7,
      counterexample: '["a\nb"]',
    });
  });

  it('reads it through the colours of a terminal', () => {
    const esc = String.fromCharCode(27);
    expect(counterexampleOf(`${esc}[31m${WALLS}${esc}[39m`)?.seed).toBe(1241333394);
  });

  it('is none for a timeout, an interrupted property, a property’s own time limit or another error', () => {
    for (const message of [
      TIMEOUT,
      'Error: Property interrupted after 12 tests\n{ seed: 5 }',
      `${failure(5, '0', '[1]')}\nGot error: Property timeout: exceeded limit of 100 milliseconds`,
      'AssertionError: expected 1 to be 2',
      'Error: Property failed after 3 tests',
      '',
    ])
      expect(counterexampleOf(message)).toBeNull();
  });
});

describe('what a night of suites found, and what failed', () => {
  const read = (...packages: PackageRun[]) => readNight(packages, ROOT);

  it('a test that failed with a counterexample is a finding, named by package and test', () => {
    const { findings, failures } = read(
      failed('@my-home/web', report('apps/web', [test('cover every wall once', [WALLS])])),
    );
    expect(failures).toEqual([]);
    expect(findings).toEqual([
      {
        key: 'web: the wall faces › cover every wall once',
        package: '@my-home/web',
        test: 'the wall faces › cover every wall once',
        file: 'apps/web/src/builder/faces.property.test.ts',
        seed: 1241333394,
        path: '904:1:0',
        runs: 905,
        shrunk: 12,
        counterexample: '[{"id":"wall-7","start":[0,0],"end":[3.2,0]}]',
      },
    ]);
  });

  it('reads every package: a finding in one hides none in another', () => {
    const { findings } = read(
      failed('@my-home/shared', report('packages/shared', [test('a', [failure(1, '0', '[1]')])])),
      { name: '@my-home/api', status: 'passed', message: '', report: null },
      failed('@my-home/web', report('apps/web', [test('b', [failure(2, '0', '[2]')])])),
    );
    expect(findings.map(({ key }) => key)).toEqual([
      'shared: the wall faces › a',
      'web: the wall faces › b',
    ]);
  });

  it('a timeout or any other error is no finding: it fails, also beside a finding', () => {
    const { findings, failures } = read(
      failed(
        '@my-home/api',
        report('apps/api', [
          test('writes', [TIMEOUT], []),
          test('reads', [WALLS, 'Error: afterEach failed'], []),
          test('finds', [WALLS], []),
        ]),
      ),
    );
    expect(findings.map(({ key }) => key)).toEqual(['api: finds']);
    expect(failures).toEqual([
      '@my-home/api: "writes" (apps/api/src/builder/faces.property.test.ts) failed without a counterexample: Error: Test timed out in 150000ms.',
      '@my-home/api: "reads" (apps/api/src/builder/faces.property.test.ts) failed without a counterexample: Error: afterEach failed',
    ]);
  });

  it('a package that failed fails without a report, with a report of no failed test, or when a file did not load', () => {
    const broken: VitestReport = {
      testResults: [
        {
          name: `${ROOT}/apps/web/src/a.test.ts`,
          status: 'failed',
          message: 'Cannot find module ./gone',
          assertionResults: [],
        },
      ],
    };
    expect(read(failed('@my-home/render', null)).failures).toEqual([
      '@my-home/render: failed and left no report of its tests (command failed with exit code 1)',
    ]);
    expect(read(failed('@my-home/web', report('apps/web', [test('a')]))).failures).toEqual([
      '@my-home/web: failed, and its report names no failed test (command failed with exit code 1)',
    ]);
    expect(read(failed('@my-home/web', broken)).failures).toEqual([
      '@my-home/web: apps/web/src/a.test.ts failed outside a test: Cannot find module ./gone',
    ]);
  });

  it('a package that did not run to an end fails; one that passed is not read', () => {
    const stale = report('apps/web', [test('a', [WALLS])]);
    expect(read({ name: '@my-home/web', status: 'passed', message: '', report: stale })).toEqual({
      findings: [],
      failures: [],
    });
    expect(
      read({ name: '@my-home/web', status: 'running', message: '', report: null }).failures,
    ).toEqual(['@my-home/web: its tests did not run to an end (running)']);
  });
});

describe('what of data/homes an issue may hold', () => {
  const home = {
    id: 'home-1',
    name: 'The Old House',
    rooms: [
      { id: 'room-kitchen', name: 'Kitchen', finish: 'oak-parquet', tint: '#a1b2c3', area: 12.5 },
      { id: 'room-hall', name: 'Hall', note: 'Measured from photo 12, by the cellar door.' },
    ],
  };
  const texts = homeText([home]);

  it('takes every string that is no id or code as the house’s own text', () => {
    expect(texts.toSorted()).toEqual(
      [
        'Hall',
        'Kitchen',
        'Measured from photo 12, by the cellar door.',
        'The Old House',
      ].toSorted(),
    );
  });

  it('leaves ids, codes and numbers in a counterexample, and takes names and notes out', () => {
    const cleaned = withoutHomeText(JSON.stringify([home.rooms[0], home.rooms[1], 3.25]), texts);
    expect(cleaned).toContain('"room-kitchen"');
    expect(cleaned).toContain('"oak-parquet"');
    expect(cleaned).toContain('"#a1b2c3"');
    expect(cleaned).toContain('12.5');
    expect(cleaned).toContain('3.25');
    expect(cleaned).toContain(`"name":"${HOME_TEXT}"`);
    for (const text of texts) expect(cleaned).not.toContain(text);
    expect(withoutHomeText('near Measured from photo 12, by the cellar door. end', texts)).toBe(
      `near ${HOME_TEXT} end`,
    );
  });

  it('leaves no name, description or note of the real data/homes in a counterexample', () => {
    const homes = ['home.json', 'home.seed.json'].map((name): unknown =>
      JSON.parse(readFileSync(path.join(REPO_ROOT, 'data/homes', name), 'utf8')),
    );
    const real = homeText(homes);
    const cleaned = withoutHomeText(JSON.stringify(homes), real);
    const leaked: string[] = [];
    const walk = (value: unknown, key: string) => {
      if (typeof value === 'string') {
        if (['name', 'description', 'note'].includes(key) && value !== HOME_TEXT)
          leaked.push(value);
      } else if (Array.isArray(value)) value.forEach((one) => walk(one, key));
      else if (value && typeof value === 'object')
        for (const [inner, one] of Object.entries(value)) walk(one, inner);
    };
    walk(JSON.parse(cleaned), '');
    expect(leaked.filter((text) => /[A-Z\s]/.test(text))).toEqual([]);
    expect(real.length).toBeGreaterThan(100);
  });
});

const FINDING: Finding = {
  key: 'web: the wall faces › cover every wall once',
  package: '@my-home/web',
  test: 'the wall faces › cover every wall once',
  file: 'apps/web/src/builder/faces.property.test.ts',
  seed: 1241333394,
  path: '904:1:0',
  runs: 905,
  shrunk: 12,
  counterexample: '[{"id":"wall-7","name":"Kitchen wall"}]',
};
const SEEN = {
  commit: 'c'.repeat(40),
  runUrl: 'https://github.example/o/r/actions/runs/42',
  texts: ['Kitchen wall'],
  limitDays: 7,
};

describe('the text of a finding’s issue', () => {
  it('holds the seed, the path, the shrunk counterexample, the commit, the run and the replay', () => {
    const text = findingText([FINDING], SEEN, false);
    for (const part of [
      '- Property: `web: the wall faces › cover every wall once`',
      '- File: `apps/web/src/builder/faces.property.test.ts`',
      '- Seed: `1241333394`',
      '- Path: `904:1:0`',
      '- Failed after 905 cases, shrunk 12 times',
      `- Commit: ${'c'.repeat(40)}`,
      '- Run: https://github.example/o/r/actions/runs/42',
      `\`\`\`\`text\n[{"id":"wall-7","name":"${HOME_TEXT}"}]\n\`\`\`\``,
      'Replay: `PROPERTY_SEED=1241333394 pnpm --filter @my-home/web exec vitest run src/builder/faces.property.test.ts`',
      'A finding open for more than 7 days fails the night.',
      '`examples` entry',
    ])
      expect(text).toContain(part);
    expect(text).not.toContain('Kitchen wall');
  });

  it('a comment says it was found again, with the new seed, and does not repeat the rule', () => {
    const text = findingText([{ ...FINDING, seed: 99 }], SEEN, true);
    expect(text).toContain('failing again, with another random seed');
    expect(text).toContain('- Seed: `99`');
    expect(text).not.toContain('fails the night');
  });

  it('cuts a long counterexample and never lets it close its own block', () => {
    const long = findingText([{ ...FINDING, counterexample: 'x'.repeat(5000) }], SEEN, true);
    expect(long).toContain('… 1000 more characters: replay the seed for all of it');
    const ticks = findingText([{ ...FINDING, counterexample: '["`````` @someone"]' }], SEEN, true);
    expect(ticks.match(/````/g)).toHaveLength(2);
  });
});

describe('a finding left open', () => {
  const issue = (number: number, title: string, createdAt: string) => ({
    number,
    title,
    url: `u/${number}`,
    createdAt,
  });

  it('the limit is 7 days, in scripts/night-findings.json alone', () => {
    const config = FindingsConfig.parse(
      JSON.parse(readFileSync(path.join(NIGHT_SCRIPTS, 'night-findings.json'), 'utf8')),
    );
    expect(config.limitDays).toBe(7);
  });

  it('is past its limit once it is open for more than the limit, and not on the day of the limit', () => {
    const found = openFindings(
      [
        issue(5, '[property] web: a', daysAgo(7, 1)),
        issue(3, '[property] web: b', daysAgo(7)),
        issue(4, '[property] shared: c', daysAgo(0, 3_600_000)),
        issue(6, '[nightly] properties: d', daysAgo(30)),
        issue(7, '[env] staging: e', daysAgo(30)),
      ],
      NOW,
      7,
    );
    expect(found.map(({ number, days, stale }) => [number, days, stale])).toEqual([
      [3, 7, false],
      [4, 0, false],
      [5, 7, true],
    ]);
    expect(openFindings([issue(8, '[property] web: a', daysAgo(8))], NOW, 10)[0]?.stale).toBe(
      false,
    );
  });

  it('counts as past its limit when its age is not known', () => {
    expect(openFindings([{ number: 1, title: '[property] x', url: 'u' }], NOW, 7)).toEqual([
      { number: 1, title: '[property] x', url: 'u', days: -1, stale: true },
    ]);
  });

  it('fails the night by itself, and beside a failed lane', () => {
    const passed: Row = { lane: 'properties', result: 'pass', cause: '', url: null, issue: '' };
    const late = lateFindings(
      openFindings(
        [issue(5, '[property] web: a', daysAgo(9)), issue(6, '[property] web: b', daysAgo(2))],
        NOW,
        7,
      ),
      7,
    );
    expect(late).toContain('1 finding of the property search (#5, 9 days) stayed open');
    expect(late).toContain('more than 7 days');
    expect(verdictOf([passed], null, late)).toMatchObject({ result: 'fail', reason: late });
    const beside = verdictOf([{ ...passed, lane: 'mutation', result: 'fail' }], null, late);
    expect(beside.reason).toContain('1 lane (mutation) failed');
    expect(beside.reason).toContain('#5, 9 days');
    expect(lateFindings(openFindings([issue(6, '[property] b', daysAgo(2))], NOW, 7), 7)).toBe('');
  });
});

const job = (name: string, conclusion: string | null = 'success'): Job => ({
  name,
  conclusion,
  url: `https://github.example/job/${encodeURIComponent(name)}`,
});
const FOUND: Lane = propertiesLane(
  'properties',
  [{ key: FINDING.key, number: 31, url: 'u/31' }],
  [],
);

describe('the lane of the property search', () => {
  it('passes with nothing found, reads "found N" with its issues, and fails on anything else', () => {
    expect(propertiesLane('properties', [], [])).toEqual({
      lane: 'properties',
      result: 'pass',
      cause: '',
    });
    expect(FOUND).toEqual({
      lane: 'properties',
      result: 'found',
      cause: `a random input broke a property: ${FINDING.key}`,
      found: 1,
      issue: '[#31](u/31)',
    });
    expect(
      propertiesLane(
        'properties',
        [
          { key: 'web: a', number: 31, url: 'u/31' },
          { key: 'shared: b', number: 32, url: 'u/32' },
        ],
        [],
      ),
    ).toMatchObject({ found: 2, issue: '[#31](u/31), [#32](u/32)' });
    expect(
      propertiesLane('properties', [{ key: 'web: a', number: 31, url: 'u/31' }], ['x', 'y']),
    ).toEqual({
      lane: 'properties',
      result: 'fail',
      cause: 'x, and 1 more: see its job; beside 1 found ([#31](u/31))',
    });
  });

  it('is "found 1" in the night’s table, with the issue, and the night passes', () => {
    const rows = rowsOf([job('properties'), job('mutation (web-save)')], [FOUND], 'develop', []);
    expect(rows[0]).toMatchObject({ result: 'found', found: 1, issue: '[#31](u/31)' });
    expect(tableOf(rows)).toContain(
      `| [properties](https://github.example/job/properties) | found 1 | a random input broke a property: ${FINDING.key.replace('|', '\\|')} | [#31](u/31) |`,
    );
    const verdict = verdictOf(rows, null);
    expect(verdict).toMatchObject({ result: 'pass', notCounted: false });
    expect(verdict.reason).toContain('The property search found 1');
  });

  it('a red job stays a failure whatever its lane says, with the lane’s cause', () => {
    const lane = propertiesLane('properties', [], ['@my-home/api: "writes" timed out']);
    const [row] = rowsOf([job('properties', 'failure')], [lane], 'develop', []);
    expect(row).toMatchObject({
      result: 'fail',
      cause: '@my-home/api: "writes" timed out',
      issue: 'none: open one',
    });
    expect(rowsOf([job('properties', 'failure')], [FOUND], 'develop', [])[0]?.result).toBe('fail');
    expect(rowsOf([job('properties', 'cancelled')], [FOUND], 'develop', [])[0]?.result).toBe(
      'fail',
    );
  });
});

interface Call {
  readonly args: string[];
  readonly input: string;
}

function world(given: {
  issues?: unknown;
  jobs?: Job[];
  create?: string | Error;
  comment?: Error;
  env?: Record<string, string>;
}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'findings-test-'));
  const calls: Call[] = [];
  const gh: GhRunner = async (args, input) => {
    calls.push({ args: [...args], input: input ?? '' });
    const answer = (): unknown => {
      if (args[0] === 'issue' && args[1] === 'list') return given.issues ?? [];
      if (args[0] === 'issue' && args[1] === 'create')
        return given.create ?? 'https://github.example/o/r/issues/31\n';
      if (args[0] === 'issue' && args[1] === 'comment') return given.comment ?? 'commented\n';
      return {
        jobs: [...(given.jobs ?? [job('properties')]), job('night', null)].map((one, id) => ({
          id,
          name: one.name,
          conclusion: one.conclusion,
          html_url: one.url,
        })),
      };
    };
    const value = answer();
    if (value instanceof Error) return { ok: false, message: value.message };
    return { ok: true, stdout: typeof value === 'string' ? value : JSON.stringify(value) };
  };
  const files = { output: path.join(dir, 'output'), summary: path.join(dir, 'summary') };
  const deps: NightDeps = {
    env: {
      GITHUB_REPOSITORY: 'o/r',
      GITHUB_SERVER_URL: 'https://github.example',
      GITHUB_SHA: 'c'.repeat(40),
      GITHUB_WORKSPACE: path.join(dir, 'repo'),
      RUN_ID: '42',
      GITHUB_REF_NAME: 'develop',
      GITHUB_OUTPUT: files.output,
      GITHUB_STEP_SUMMARY: files.summary,
      ...given.env,
    },
    gh,
    live: async () => null,
    sleep: async () => {},
    now: () => NOW,
  };
  const read = (file: string) => (existsSync(file) ? readFileSync(file, 'utf8') : '');
  const put = (name: string, value: unknown) => {
    mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    writeFileSync(path.join(dir, name), typeof value === 'string' ? value : JSON.stringify(value));
  };
  const file = (name: string) => path.join(dir, name);
  put('homes/home.json', { id: 'home-1', rooms: [{ id: 'room-1', name: 'Kitchen wall' }] });
  return {
    calls,
    written: () => calls.filter(({ args }) => args[1] === 'create' || args[1] === 'comment'),
    put,
    file,
    summary: () => read(files.summary),
    output: () => read(files.output),
    json: (name: string) => JSON.parse(read(file(name))) as unknown,
    suites: (packages: Record<string, { status: string; tests?: ReturnType<typeof test>[] }>) => {
      const executionStatus: Record<string, { status: string; message?: string }> = {};
      for (const [at, { status, tests }] of Object.entries(packages)) {
        const full = path.join(dir, 'repo', at);
        put(`repo/${at}/package.json`, { name: `@my-home/${path.basename(at)}` });
        executionStatus[full] =
          status === 'failure'
            ? { status, message: 'command failed with exit code 1' }
            : { status };
        if (tests)
          put(`reports/${path.basename(at)}.json`, {
            testResults: [
              {
                name: `${full}/src/builder/faces.property.test.ts`,
                status: tests.some((one) => one.status === 'failed') ? 'failed' : 'passed',
                message: '',
                assertionResults: tests,
              },
            ],
          });
      }
      put('pnpm-exec-summary.json', { executionStatus });
    },
    run: async (...args: string[]) => {
      const io = captureIo();
      const code = await execute(
        night(() => deps),
        args,
        io,
      );
      return { code, io };
    },
    properties: async function (exit: number) {
      return this.run(
        'properties',
        '--exit',
        String(exit),
        '--summary',
        file('pnpm-exec-summary.json'),
        '--reports',
        file('reports'),
        '--homes',
        file('homes'),
        '--out',
        file('lane.json'),
      );
    },
  };
}

const KITCHEN = failure(77, '3:1', '[{"id":"wall-7","name":"Kitchen wall"}]', 4, 2);
const TITLE = '[property] web: the wall faces › cover every wall once';

describe('night.sh properties', () => {
  it('a night without a failure passes, and asks GitHub nothing', async () => {
    const w = world({});
    const { code } = await w.properties(0);
    expect(code).toBe(EXIT.ok);
    expect(w.json('lane.json')).toEqual({ lane: 'properties', result: 'pass', cause: '' });
    expect(w.calls).toEqual([]);
  });

  it('a counterexample on develop opens one issue, and the lane reads found 1 and stays green', async () => {
    const w = world({});
    w.suites({
      'packages/shared': { status: 'passed' },
      'apps/web': { status: 'failure', tests: [test('cover every wall once', [KITCHEN])] },
    });
    const { code, io } = await w.properties(1);
    expect(code).toBe(EXIT.ok);
    expect(w.json('lane.json')).toEqual({
      lane: 'properties',
      result: 'found',
      cause: 'a random input broke a property: web: the wall faces › cover every wall once',
      found: 1,
      issue: '[#31](https://github.example/o/r/issues/31)',
    });
    expect(w.output()).toBe('result=found\n');
    expect(io.output()).toContain('::notice::properties: found 1.');
    const [created, ...more] = w.written();
    expect(more).toEqual([]);
    expect(created?.args).toEqual([
      'issue',
      'create',
      '--repo',
      'o/r',
      '--title',
      TITLE,
      '--body-file',
      '-',
    ]);
    for (const part of [
      '- Seed: `77`',
      '- Path: `3:1`',
      '- File: `apps/web/src/builder/faces.property.test.ts`',
      `- Commit: ${'c'.repeat(40)}`,
      '- Run: https://github.example/o/r/actions/runs/42',
      `[{"id":"wall-7","name":"${HOME_TEXT}"}]`,
    ])
      expect(created?.input).toContain(part);
    expect(created?.input).not.toContain('Kitchen wall');
    expect(w.summary()).toContain(
      'seed `77`, path `3:1`, issue [#31](https://github.example/o/r/issues/31)',
    );
  });

  it('the same property comments on its open issue instead of opening another', async () => {
    const w = world({
      issues: [
        { number: 12, title: TITLE, url: 'u/12' },
        { number: 13, title: '[property] web: another', url: 'u/13' },
      ],
    });
    w.suites({
      'apps/web': { status: 'failure', tests: [test('cover every wall once', [KITCHEN])] },
    });
    expect((await w.properties(1)).code).toBe(EXIT.ok);
    const [commented, ...more] = w.written();
    expect(more).toEqual([]);
    expect(commented?.args).toEqual([
      'issue',
      'comment',
      '12',
      '--repo',
      'o/r',
      '--body-file',
      '-',
    ]);
    expect(commented?.input).toContain('failing again, with another random seed');
    expect(w.json('lane.json')).toMatchObject({ result: 'found', issue: '[#12](u/12)' });
  });

  it('every package is read: two properties in two packages are two issues, and found 2', async () => {
    const w = world({});
    w.suites({
      'packages/shared': { status: 'failure', tests: [test('redirects', [KITCHEN], [])] },
      'apps/web': { status: 'failure', tests: [test('syncs', [KITCHEN], [])] },
    });
    expect((await w.properties(1)).code).toBe(EXIT.ok);
    expect(w.written().map(({ args }) => args[5])).toEqual([
      '[property] shared: redirects',
      '[property] web: syncs',
    ]);
    expect(w.json('lane.json')).toMatchObject({ result: 'found', found: 2 });
  });

  it('a timeout is no finding: the lane fails, and a finding beside it still gets its issue', async () => {
    const w = world({});
    w.suites({
      'apps/api': { status: 'failure', tests: [test('writes', [TIMEOUT], [])] },
      'apps/web': { status: 'failure', tests: [test('cover every wall once', [KITCHEN])] },
    });
    const { code, io } = await w.properties(1);
    expect(code).toBe(EXIT.error);
    expect(w.written()).toHaveLength(1);
    const lane = w.json('lane.json') as Lane;
    expect(lane.result).toBe('fail');
    expect(lane.cause).toContain('"writes"');
    expect(lane.cause).toContain('failed without a counterexample: Error: Test timed out');
    expect(lane.cause).toContain('beside 1 found');
    expect(io.output()).toContain('::error::properties:');
  });

  it('a package that failed without a report, or a night without pnpm’s summary, fails', async () => {
    const w = world({});
    w.suites({ 'apps/render': { status: 'failure' } });
    expect((await w.properties(1)).code).toBe(EXIT.error);
    expect((w.json('lane.json') as Lane).cause).toContain('left no report of its tests');

    const none = world({});
    expect((await none.properties(1)).code).toBe(EXIT.error);
    expect((none.json('lane.json') as Lane).cause).toContain('pnpm left no summary');

    const green = world({});
    green.suites({ 'apps/web': { status: 'passed' } });
    expect((await green.properties(137)).code).toBe(EXIT.error);
    expect((green.json('lane.json') as Lane).cause).toContain('no package is named as failed');
  });

  it('a finding that could not be written fails the lane', async () => {
    for (const given of [
      { create: new Error('HTTP 403: Resource not accessible by integration') },
      { create: 'created\n' },
      { issues: new Error('HTTP 502') },
    ]) {
      const w = world(given);
      w.suites({
        'apps/web': { status: 'failure', tests: [test('cover every wall once', [KITCHEN])] },
      });
      expect((await w.properties(1)).code).toBe(EXIT.error);
      expect((w.json('lane.json') as Lane).result).toBe('fail');
    }
  });

  it('on a branch a finding opens no issue and fails the lane, with its seed', async () => {
    const w = world({ env: { GITHUB_REF_NAME: 'fix/x' } });
    w.suites({
      'apps/web': { status: 'failure', tests: [test('cover every wall once', [KITCHEN])] },
    });
    const { code } = await w.properties(1);
    expect(code).toBe(EXIT.error);
    expect(w.calls).toEqual([]);
    expect((w.json('lane.json') as Lane).cause).toBe(
      'found on fix/x, where a finding opens no issue and fails: "web: the wall faces › cover every wall once" (seed 77, path 3:1)',
    );
  });

  it('writes nothing when data/homes cannot be read, and refuses arguments it does not know', async () => {
    const w = world({});
    w.suites({
      'apps/web': { status: 'failure', tests: [test('cover every wall once', [KITCHEN])] },
    });
    const { code } = await w.run(
      'properties',
      '--exit',
      '1',
      '--summary',
      w.file('pnpm-exec-summary.json'),
      '--reports',
      w.file('reports'),
      '--homes',
      w.file('no-homes'),
      '--out',
      w.file('lane.json'),
    );
    expect(code).toBe(EXIT.error);
    expect(w.written()).toEqual([]);
    expect((await w.run('properties', '--exit', '1')).code).toBe(EXIT.usage);
    expect(
      (
        await w.run(
          'properties',
          '--exit',
          'x',
          '--summary',
          's',
          '--reports',
          'r',
          '--homes',
          'h',
          '--out',
          w.file('lane.json'),
        )
      ).code,
    ).toBe(EXIT.usage);
  });
});

describe('night.sh summary with the property search', () => {
  const summary = (w: ReturnType<typeof world>) =>
    w.run('summary', '--lanes', w.file('lanes'), '--record', w.file('night.json'));
  const finding = (number: number, createdAt: string) => ({
    number,
    title: `[property] web: finding ${number}`,
    url: `u/${number}`,
    createdAt,
  });

  it('a lane that found 1 leaves the night a pass, and the table says found 1 with the issue', async () => {
    const w = world({ issues: [finding(31, daysAgo(0))] });
    w.put('lanes/night-lane-properties/night-lane.json', FOUND);
    const { code, io } = await summary(w);
    expect(code).toBe(EXIT.ok);
    expect(NightVerdict.parse(w.json('night.json'))).toMatchObject({
      result: 'pass',
      findings: [{ number: 31, days: 0, stale: false }],
    });
    expect(w.summary()).toContain('| found 1 |');
    expect(w.summary()).toContain('| [#31](u/31) |');
    expect(w.summary()).toContain('- [#31](u/31) [property] web: finding 31: open 0 days');
    expect(io.output()).toContain('::notice::The night on develop: pass.');
  });

  it('a finding open past its limit fails the night, though every lane passed', async () => {
    const w = world({ issues: [finding(20, daysAgo(8)), finding(31, daysAgo(7))] });
    const { code, io } = await summary(w);
    expect(code).toBe(EXIT.error);
    expect(w.json('night.json')).toMatchObject({ result: 'fail' });
    expect(io.output()).toContain('::error::The night on develop: FAIL. 1 finding');
    expect(w.summary()).toContain('open 8 days, **past its limit**');
    expect(w.summary()).toContain('finding 31: open 7 days\n');
  });

  it('a branch is not judged by develop’s findings, and unlisted issues fail no night', async () => {
    const branch = world({ issues: [finding(20, daysAgo(30))], env: { GITHUB_REF_NAME: 'x' } });
    expect((await summary(branch)).code).toBe(EXIT.ok);
    expect(branch.json('night.json')).not.toHaveProperty('findings');

    const unlisted = world({ issues: new Error('HTTP 502') });
    expect((await summary(unlisted)).code).toBe(EXIT.ok);
    expect(unlisted.json('night.json')).toMatchObject({ result: 'pass', findings: null });
    expect(unlisted.summary()).toContain('could not be listed: none was judged for its age');
  });

  it('prints nothing about findings when none is open', () => {
    const night: NightVerdict = {
      night: NOW.toISOString(),
      run: '42',
      branch: 'develop',
      result: 'pass',
      reason: 'Every lane passed.',
      notCounted: false,
      rows: [],
      findings: [],
    };
    expect(summaryOf(night, null)).not.toContain('findings');
  });
});
