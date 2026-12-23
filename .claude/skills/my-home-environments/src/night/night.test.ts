import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { night, type NightDeps } from '../commands/night';
import { EXIT, execute } from '../exit';
import { captureIo, fakeGh } from '../testing';
import {
  afterLane,
  environmentCause,
  issueOf,
  type Job,
  type Lane,
  laneKey,
  laneOf,
  NightVerdict,
  type Row,
  rowsOf,
  stagingLane,
  summaryOf,
  tableOf,
  verdictOf,
} from './decide';

const MAIN = 'a'.repeat(40);
const OTHER = 'b'.repeat(40);
const SERVER_520 = 'server  phone: 520 script /assets/SkCard-d4usequS.js';
const CONSOLE_520 =
  '      browser error  console: Failed to load resource: the server responded with a status of 520 () | at https://home-staging.example/assets/SkCard.js:1:1 | page https://home-staging.example/catalog';
const UNANSWERED =
  'FAILED: desktop: page.goto: Timeout 60000ms exceeded. Opening /, unanswered: document /';
const DEPLOY = 'another deploy came first: staging ran bbb before the check, not aaa';

describe('a cause of the environment in a failed check’s log', () => {
  it.each([
    [SERVER_520, '520'],
    [CONSOLE_520, '520'],
    ['server  desktop: 522 fetch /api/homes', '522'],
    ['browser error  console: the server responded with a status of 530 ()', '530'],
  ])('an answer of the edge for an origin that gave none: %s', (line, status) => {
    expect(environmentCause(`ok    one\n${line}\nFAILED: locator.waitFor: Timeout`)).toContain(
      `the edge answered ${status}`,
    );
  });

  it('a page whose document was never answered, as the catalogue check and a load say it', () => {
    expect(environmentCause(UNANSWERED)).toContain('the page / never answered');
    expect(
      environmentCause(
        'FAILED: p: page.goto: Timeout 60000ms exceeded. Opening /catalog, unanswered: script /a.js, document /catalog, image /x.png',
      ),
    ).toContain('the page /catalog never answered');
    expect(
      environmentCause(
        'FAILED: page.goto: Timeout 60000ms exceeded.\nstill unanswered: GET / 60 s (sent)\nthe page never answered: document /\nanswers by protocol: none',
      ),
    ).toContain('the page / never answered');
  });

  it.each([
    'server  phone: 500 fetch /api/homes/home',
    'server  phone: 502 fetch /api/homes/home',
    'browser error  console: the server responded with a status of 503 ()',
    'browser error  console: the server responded with a status of 404 ()',
    'browser error  pageerror: Cannot read properties of undefined | at app.js:1:5200',
    'FAILED: locator.click: Timeout 15000ms exceeded.',
    'FAILED: page.goto: Timeout 60000ms exceeded.\nstill unanswered: GET /api/homes 60 s (sent)',
    'FAILED: desktop: page.goto: Timeout 60000ms exceeded. Opening /, unanswered: script /assets/a.js',
    'FAIL  the marker is gone within 1500 ms: 2904 ms',
  ])('what the app or its own api produces is none: %s', (line) => {
    expect(environmentCause(line)).toBeNull();
  });
});

describe('the lane of one check on staging', () => {
  const lane = (check: Parameters<typeof laneOf>[1], log = '') =>
    laneOf('checks (catalog 1/2)', check, log, []);

  it('a check that passed passes, whatever its log says', () => {
    expect(lane({ result: 'pass', cause: '' }, SERVER_520)).toEqual({
      lane: 'checks (catalog 1/2)',
      result: 'pass',
      cause: '',
    });
  });

  it('exit 6 of staging-checks.sh is not counted, with the cause the check named', () => {
    expect(lane({ result: 'not-counted', cause: DEPLOY })).toMatchObject({
      result: 'not-counted',
      cause: DEPLOY,
    });
  });

  it('a failed check fails with its first FAIL line', () => {
    expect(
      lane(
        { result: 'fail', cause: '' },
        'ok    one\nFAIL  the sheet opens\nFAILED: 1 check failed',
      ),
    ).toMatchObject({ result: 'fail', cause: 'FAIL  the sheet opens' });
    expect(lane({ result: 'fail', cause: '' }, 'ok    one')).toMatchObject({
      result: 'fail',
      cause: 'the check failed: see its job',
    });
  });

  it('a failed check whose log shows the edge’s error or an unanswered page is not counted, naming it', () => {
    const edge = lane({ result: 'fail', cause: '' }, `${SERVER_520}\nFAIL  no browser errors: 2`);
    expect(edge.result).toBe('not-counted');
    expect(edge.cause).toContain('the edge answered 520');
    expect(lane({ result: 'fail', cause: '' }, UNANSWERED).result).toBe('not-counted');
  });

  it('a check that left no result failed: it did not run to its end', () => {
    expect(lane(null, SERVER_520)).toMatchObject({
      result: 'fail',
      cause: 'the check did not run to its result: see its job',
    });
  });

  it('a token in the FAIL line is cut out of the cause', () => {
    const secret = 'ghp_abcdefghijklmnopqrstuvwxyz0123456789';
    expect(lane({ result: 'fail', cause: '' }, `FAIL  the key ${secret} works`).cause).toBe(
      'FAIL  the key [redacted-github-token] works',
    );
  });
});

describe('what staging runs tonight', () => {
  it('main’s head is counted', () => {
    expect(stagingLane({ commit: MAIN, release: 'r' }, MAIN, '')).toEqual({
      lane: 'staging',
      result: 'pass',
      cause: '',
    });
  });

  it('another commit than main’s head is not counted, naming both', () => {
    const lane = stagingLane({ commit: OTHER, release: 'r' }, MAIN, '');
    expect(lane.result).toBe('not-counted');
    expect(lane.cause).toContain("staging runs bbbbbbb, not main's head aaaaaaa");
  });

  it('no answer is not counted; an answer that names no commit fails', () => {
    expect(stagingLane(null, MAIN, '6 tries over 50 s')).toMatchObject({
      result: 'not-counted',
      cause: 'staging did not answer which commit it runs (/api/health/live, 6 tries over 50 s)',
    });
    expect(stagingLane({ commit: '', release: '' }, MAIN, '').result).toBe('fail');
  });
});

describe('a job that reads what other lanes measured', () => {
  it('is not counted when one of them was, and has nothing to say otherwise', () => {
    const counted: Lane = { lane: 'perf 1/2', result: 'pass', cause: '' };
    const open: Lane = { lane: 'perf 2/2', result: 'not-counted', cause: DEPLOY };
    expect(afterLane('perf-timed', [counted, open])).toEqual({
      lane: 'perf-timed',
      result: 'not-counted',
      cause: `perf 2/2 was not counted (${DEPLOY})`,
    });
    expect(afterLane('perf-timed', [counted, { ...counted, result: 'fail' }])).toBeNull();
  });
});

const job = (name: string, conclusion: string | null = 'success'): Job => ({
  name,
  conclusion,
  url: `https://github.example/job/${encodeURIComponent(name)}`,
});
const NIGHT = [
  job('staging / staging'),
  job('staging / perf 1/2'),
  job('staging / perf-timed'),
  job('staging / checks (live)'),
  job('staging / checks (catalog 1/2)'),
  job('properties'),
  job('mutation (web-save)'),
];
const withJob = (name: string, conclusion: string | null) =>
  NIGHT.map((one) => (one.name === name ? job(name, conclusion) : one));
const results = (rows: readonly Row[]) =>
  Object.fromEntries(rows.map(({ lane, result }) => [lane, result]));
const rowOf = (rows: readonly Row[], lane: string) => rows.find((row) => row.lane === lane);

describe('the rows of the night, from every job and the lanes', () => {
  it('a green job passes, under its name without the workflow it is called from', () => {
    const rows = rowsOf(NIGHT, [], 'main', []);
    expect(rows.map(({ lane }) => lane)).toEqual([
      'staging',
      'perf 1/2',
      'perf-timed',
      'checks (live)',
      'checks (catalog 1/2)',
      'properties',
      'mutation (web-save)',
    ]);
    expect(rows.every(({ result, cause, issue }) => result === 'pass' && !cause && !issue)).toBe(
      true,
    );
  });

  it('a green job is not counted when its lane says so, with the lane’s cause', () => {
    const rows = rowsOf(
      NIGHT,
      [{ lane: 'checks (catalog 1/2)', result: 'not-counted', cause: DEPLOY }],
      'main',
      [],
    );
    expect(rowOf(rows, 'checks (catalog 1/2)')).toMatchObject({
      result: 'not-counted',
      cause: DEPLOY,
      issue: 'none',
    });
    expect(rowOf(rows, 'checks (live)')?.result).toBe('pass');
  });

  it('a job that is not green fails, whatever its lane says', () => {
    const lanes: Lane[] = [
      { lane: 'checks (live)', result: 'not-counted', cause: DEPLOY },
      { lane: 'perf 1/2', result: 'fail', cause: 'FAIL  3 programs linked' },
    ];
    const failed = (name: string, conclusion: string | null) =>
      rowOf(rowsOf(withJob(`staging / ${name}`, conclusion), lanes, 'main', []), name);
    expect(failed('checks (live)', 'failure')).toMatchObject({
      result: 'fail',
      cause: `its job failed after its check was not counted (${DEPLOY})`,
    });
    expect(failed('perf 1/2', 'failure')).toMatchObject({
      result: 'fail',
      cause: 'FAIL  3 programs linked',
      issue: 'none: open one',
    });
    expect(failed('perf-timed', 'failure')?.cause).toBe('failure: see its job');
    expect(failed('perf-timed', 'timed_out')?.cause).toBe('timed_out: see its job');
    expect(failed('checks (live)', 'cancelled')).toMatchObject({
      result: 'fail',
      cause: 'cancelled',
    });
    expect(failed('checks (live)', null)).toMatchObject({
      result: 'fail',
      cause: 'it did not finish',
    });
  });

  it('a lane outside staging is never not counted: its job alone says so', () => {
    const rows = rowsOf(
      withJob('properties', 'failure'),
      [{ lane: 'properties', result: 'not-counted', cause: 'x' }],
      'main',
      [],
    );
    expect(rowOf(rows, 'properties')).toMatchObject({
      result: 'fail',
      cause: 'failure: see its job',
    });
  });

  it('staging on another commit: its own row is not counted, and the lanes it skipped add no row', () => {
    const jobs = [
      job('staging / staging'),
      job('staging / perf', 'skipped'),
      job('staging / perf-timed', 'skipped'),
      job('staging / checks', 'skipped'),
      job('properties'),
    ];
    const cause = "staging runs bbbbbbb, not main's head aaaaaaa";
    const rows = rowsOf(jobs, [{ lane: 'staging', result: 'not-counted', cause }], 'main', []);
    expect(results(rows)).toEqual({ staging: 'not-counted', properties: 'pass' });
    expect(rows[0]?.cause).toBe(cause);
  });

  it('a lane on staging that was skipped though staging was counted failed', () => {
    const rows = rowsOf(withJob('staging / perf-timed', 'skipped'), [], 'main', []);
    expect(rowOf(rows, 'perf-timed')).toMatchObject({
      result: 'fail',
      cause: 'skipped: it did not run',
    });
    expect(
      rowOf(rowsOf(withJob('properties', 'skipped'), [], 'main', []), 'properties')?.result,
    ).toBe('fail');
  });

  it('on a branch the lanes on staging did not run, and that is said; on main the same skip fails', () => {
    const jobs = [job('staging', 'skipped'), job('properties'), job('mutation (web-save)')];
    const branch = rowsOf(jobs, [], 'fix/x', []);
    expect(results(branch)).toEqual({
      staging: 'not-run',
      properties: 'pass',
      'mutation (web-save)': 'pass',
    });
    expect(branch[0]?.cause).toContain("dispatched on fix/x: the lanes on staging judge main's");
    expect(rowsOf(jobs, [], 'main', [])[0]?.result).toBe('fail');
  });
});

describe('the issue of a lane', () => {
  const issues = [
    { number: 7, title: '[nightly] catalog: the piece page stays', url: 'u/7' },
    { number: 8, title: '[env] staging: the host is down', url: 'u/8' },
    { number: 9, title: '[Nightly] Mutation (web-save): below its floor', url: 'u/9' },
  ];

  it('is keyed by the lane without its shard', () => {
    expect(laneKey('checks (catalog 1/2)')).toBe('catalog');
    expect(laneKey('checks (live)')).toBe('live');
    expect(laneKey('perf 2/2')).toBe('perf');
    expect(laneKey('mutation (web-save)')).toBe('mutation (web-save)');
    expect(laneKey('perf-timed')).toBe('perf-timed');
  });

  it('is the open issue titled for the lane; a not counted lane on staging also takes the environment’s', () => {
    expect(issueOf('checks (catalog 2/2)', 'fail', true, issues)).toBe('[#7](u/7)');
    expect(issueOf('mutation (web-save)', 'fail', false, issues)).toBe('[#9](u/9)');
    expect(issueOf('checks (live)', 'not-counted', true, issues)).toBe('[#8](u/8)');
    expect(issueOf('checks (live)', 'fail', true, issues)).toBe('none: open one');
    expect(issueOf('properties', 'fail', false, issues)).toBe('none: open one');
  });

  it('is empty for a lane that passed or did not run, and says when the issues could not be listed', () => {
    expect(issueOf('checks (catalog 1/2)', 'pass', true, issues)).toBe('');
    expect(issueOf('staging', 'not-run', true, issues)).toBe('');
    expect(issueOf('properties', 'fail', false, null)).toBe('the issues could not be listed');
  });
});

const row = (lane: string, result: Row['result']): Row => ({
  lane,
  result,
  cause: result === 'pass' ? '' : 'a cause',
  url: null,
  issue: '',
});
const before = (result: NightVerdict['result'], notCounted: boolean): NightVerdict => ({
  night: '2026-12-22T01:30:00.000Z',
  run: '41',
  branch: 'main',
  result,
  reason: '',
  notCounted,
  rows: [],
});

describe('the night’s one result', () => {
  const green = [row('staging', 'pass'), row('properties', 'pass')];
  const open = [row('staging', 'not-counted'), row('properties', 'pass')];

  it('passes when every lane passed', () => {
    expect(verdictOf(green, null)).toMatchObject({ result: 'pass', notCounted: false });
    expect(verdictOf(green, before('not-counted', true)).result).toBe('pass');
  });

  it('fails on any failed lane, also beside lanes not counted', () => {
    const verdict = verdictOf([...open, row('checks (live)', 'fail')], null);
    expect(verdict).toMatchObject({ result: 'fail', notCounted: true });
    expect(verdict.reason).toContain('1 lane (checks (live)) failed');
  });

  it('is not counted, and no pass, when a lane was not counted and none failed', () => {
    for (const previous of [null, before('pass', false), before('fail', false)]) {
      const verdict = verdictOf(open, previous);
      expect(verdict).toMatchObject({ result: 'not-counted', notCounted: true });
      expect(verdict.reason).toContain('is no pass');
    }
  });

  it('fails on a second not counted night in a row, also when the first failed for another lane', () => {
    for (const previous of [before('not-counted', true), before('fail', true)]) {
      const verdict = verdictOf(open, previous);
      expect(verdict.result).toBe('fail');
      expect(verdict.reason).toContain('a second not counted night in a row fails');
      expect(verdict.reason).toContain('run 41');
    }
  });

  it('passes on a branch with the lanes on staging not run, saying so; with no lane at all it fails', () => {
    const verdict = verdictOf([row('staging', 'not-run'), row('properties', 'pass')], null);
    expect(verdict.result).toBe('pass');
    expect(verdict.reason).toBe('Every lane that ran passed; 1 lane (staging) did not run.');
    expect(verdictOf([], null).result).toBe('fail');
  });
});

describe('the table a person reads', () => {
  it('has lane, result, cause and issue, a link to each job, and no cell that breaks it', () => {
    const table = tableOf([
      { lane: 'checks (live)', result: 'fail', cause: 'a | b\n c', url: 'u/1', issue: '[#7](u/7)' },
      { lane: 'staging', result: 'not-counted', cause: 'why', url: null, issue: 'none' },
    ]);
    expect(table).toBe(
      '| Lane | Result | Cause | Issue |\n| --- | --- | --- | --- |\n' +
        '| [checks (live)](u/1) | **FAIL** | a \\| b c | [#7](u/7) |\n' +
        '| staging | not counted | why | none |\n',
    );
  });

  it('is headed by the result and says what the night before was', () => {
    const night = { ...before('not-counted', true), run: '42', reason: 'Why.' };
    expect(summaryOf(night, null)).toContain('### The night on `main`: NOT COUNTED\n\nWhy.\n');
    expect(summaryOf(night, null)).toContain('No night before this one on main left a result.');
    expect(summaryOf(night, before('fail', true))).toContain(
      'The night before on main (run 41): FAIL, with lanes not counted.',
    );
  });
});

function world(given: {
  jobs?: Job[] | Error;
  issues?: unknown;
  live?: ({ commit: string; release: string } | null)[];
  head?: string | Error;
  env?: Record<string, string>;
}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'night-test-'));
  const lives = [...(given.live ?? [])];
  const slept: number[] = [];
  const gh = fakeGh((args) => {
    if (args[0] === 'issue') return given.issues ?? [];
    if (args[1]?.includes('/commits/main')) return given.head ?? `${MAIN}\n`;
    if (given.jobs instanceof Error) return given.jobs;
    return {
      jobs: [...(given.jobs ?? NIGHT), job('night', null)].map((one, id) => ({
        id,
        name: one.name,
        conclusion: one.conclusion,
        html_url: one.url,
      })),
    };
  });
  const files = { output: path.join(dir, 'output'), summary: path.join(dir, 'summary') };
  const deps: NightDeps = {
    env: {
      GITHUB_REPOSITORY: 'o/r',
      RUN_ID: '42',
      GITHUB_REF_NAME: 'main',
      GITHUB_OUTPUT: files.output,
      GITHUB_STEP_SUMMARY: files.summary,
      NIGHT_STAGING_TRIES: '3',
      ...given.env,
    },
    gh: gh.gh,
    live: async () => (lives.length > 1 ? lives.shift() : lives[0]) ?? null,
    sleep: async (ms) => {
      slept.push(ms);
    },
    now: () => new Date('2026-12-23T01:30:00Z'),
  };
  const read = (file: string) => (existsSync(file) ? readFileSync(file, 'utf8') : '');
  return {
    dir,
    slept,
    gh,
    run: async (...args: string[]) => {
      const io = captureIo();
      const code = await execute(
        night(() => deps),
        args,
        io,
      );
      return { code, io };
    },
    output: () => read(files.output),
    summary: () => read(files.summary),
    file: (name: string) => path.join(dir, name),
    json: (name: string) => JSON.parse(read(path.join(dir, name))) as unknown,
    put: (name: string, value: unknown) => {
      mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
      writeFileSync(
        path.join(dir, name),
        typeof value === 'string' ? value : JSON.stringify(value),
      );
    },
  };
}

describe('night.sh staging', () => {
  it('staging on main’s head is counted, and hands on its commit and release', async () => {
    const w = world({ live: [{ commit: MAIN, release: '0.1.0+abc' }] });
    const { code } = await w.run('staging', '--out', w.file('lane.json'));
    expect(code).toBe(EXIT.ok);
    expect(w.output()).toBe(`commit=${MAIN}\nrelease=0.1.0+abc\ncounted=true\nresult=pass\n`);
    expect(w.json('lane.json')).toEqual({ lane: 'staging', result: 'pass', cause: '' });
    expect(w.summary()).toContain(`staging at \`${MAIN}\``);
  });

  it('staging on another commit is not counted: no failure, a warning, and counted=false', async () => {
    const w = world({ live: [{ commit: OTHER, release: 'r' }] });
    const { code, io } = await w.run('staging', '--out', w.file('lane.json'));
    expect(code).toBe(EXIT.ok);
    expect(w.output()).toContain('counted=false\nresult=not-counted\n');
    expect(io.output()).toContain('::warning::staging: not counted, staging runs bbbbbbb');
    expect(w.summary()).toContain('### staging: the night does not count it');
  });

  it('staging that answers late is read; one that never answers is not counted after its tries', async () => {
    const late = world({ live: [null, { commit: MAIN, release: 'r' }] });
    expect((await late.run('staging', '--out', late.file('lane.json'))).code).toBe(EXIT.ok);
    expect(late.slept).toEqual([10_000]);
    expect(late.output()).toContain('counted=true');
    const never = world({ live: [null] });
    expect((await never.run('staging', '--out', never.file('lane.json'))).code).toBe(EXIT.ok);
    expect(never.slept).toEqual([10_000, 10_000]);
    expect(never.json('lane.json')).toMatchObject({
      result: 'not-counted',
      cause: 'staging did not answer which commit it runs (/api/health/live, 3 tries over 20 s)',
    });
  });

  it('fails when main’s head cannot be read, or staging names no commit', async () => {
    const unread = world({ head: new Error('HTTP 502'), live: [{ commit: MAIN, release: 'r' }] });
    expect((await unread.run('staging', '--out', unread.file('lane.json'))).code).toBe(EXIT.error);
    const unnamed = world({ live: [{ commit: 'unknown', release: '' }] });
    const { code, io } = await unnamed.run('staging', '--out', unnamed.file('lane.json'));
    expect(code).toBe(EXIT.error);
    expect(io.output()).toContain("::error::staging: staging named no commit: 'unknown'");
  });
});

describe('night.sh lane', () => {
  const lane = async (result: unknown, log: string) => {
    const w = world({});
    if (result) w.put('checks/catalog.result.json', result);
    w.put('checks/catalog.log', log);
    const ran = await w.run(
      'lane',
      'checks (catalog 1/2)',
      '--check',
      'catalog',
      '--dir',
      w.file('checks'),
      '--out',
      w.file('lane.json'),
    );
    return { ...ran, w };
  };

  it('pass exits 0, fail exits 1 with the FAIL line as an error', async () => {
    const passed = await lane({ result: 'pass', cause: '' }, 'ok    one');
    expect(passed.code).toBe(EXIT.ok);
    expect(passed.w.output()).toBe('result=pass\n');
    const failed = await lane({ result: 'fail', cause: '' }, 'FAIL  the sheet opens');
    expect(failed.code).toBe(EXIT.error);
    expect(failed.w.output()).toBe('result=fail\n');
    expect(failed.io.output()).toBe('::error::checks (catalog 1/2): FAIL  the sheet opens\n');
  });

  it('not counted exits 0 with a warning that it is not run again, and keeps the lane for the summary', async () => {
    const { code, io, w } = await lane({ result: 'not-counted', cause: DEPLOY }, '');
    expect(code).toBe(EXIT.ok);
    expect(w.output()).toBe('result=not-counted\n');
    expect(io.output()).toBe(
      `::warning::checks (catalog 1/2): not counted, ${DEPLOY}. Not run again: the next night judges it.\n`,
    );
    expect(w.json('lane.json')).toEqual({
      lane: 'checks (catalog 1/2)',
      result: 'not-counted',
      cause: DEPLOY,
    });
  });

  it('a failed check with the edge’s 520 in its log is not counted; without a result file it fails', async () => {
    const edge = await lane({ result: 'fail', cause: '' }, `${SERVER_520}\nFAIL  no errors: 2`);
    expect(edge.code).toBe(EXIT.ok);
    expect(edge.w.output()).toBe('result=not-counted\n');
    const none = await lane(null, SERVER_520);
    expect(none.code).toBe(EXIT.error);
    expect(none.w.output()).toBe('result=fail\n');
  });
});

describe('night.sh after', () => {
  it('writes a not counted lane when a lane before it was not counted, and nothing otherwise', async () => {
    const w = world({});
    w.put('lanes/night-lane-perf-0/night-lane.json', {
      lane: 'perf 1/2',
      result: 'pass',
      cause: '',
    });
    const args = ['after', 'perf-timed', '--lanes', w.file('lanes'), '--out', w.file('lane.json')];
    expect((await w.run(...args)).code).toBe(EXIT.ok);
    expect(w.output()).toBe('result=pass\n');
    expect(existsSync(w.file('lane.json'))).toBe(false);
    w.put('lanes/night-lane-perf-1/night-lane.json', {
      lane: 'perf 2/2',
      result: 'not-counted',
      cause: DEPLOY,
    });
    expect((await w.run(...args)).code).toBe(EXIT.ok);
    expect(w.output()).toBe('result=pass\nresult=not-counted\n');
    expect(w.json('lane.json')).toMatchObject({ lane: 'perf-timed', result: 'not-counted' });
  });
});

describe('night.sh summary', () => {
  const summary = async (w: ReturnType<typeof world>, previous?: NightVerdict) => {
    if (previous) w.put('previous/night.json', previous);
    return w.run(
      'summary',
      '--lanes',
      w.file('lanes'),
      '--record',
      w.file('night.json'),
      ...(previous ? ['--previous', w.file('previous/night.json')] : []),
    );
  };
  const notCounted = (w: ReturnType<typeof world>) =>
    w.put('lanes/night-lane-checks-1/night-lane.json', {
      lane: 'checks (catalog 1/2)',
      result: 'not-counted',
      cause: DEPLOY,
    });

  it('a green night passes, records it, and leaves its own job out of the table', async () => {
    const w = world({});
    const { code, io } = await summary(w);
    expect(code).toBe(EXIT.ok);
    expect(NightVerdict.parse(w.json('night.json'))).toMatchObject({
      night: '2026-12-23T01:30:00.000Z',
      run: '42',
      branch: 'main',
      result: 'pass',
      notCounted: false,
    });
    expect(w.summary()).toContain('### The night on `main`: pass');
    expect(w.summary()).not.toContain('| night |');
    expect(io.output()).toContain('::notice::The night on main: pass. Every lane passed.');
    expect(w.gh.calls[0]).toEqual([
      'api',
      'repos/o/r/actions/runs/42/jobs?filter=latest&per_page=100',
    ]);
  });

  it('a first not counted night exits 0 with a warning, and is recorded as not counted', async () => {
    const w = world({});
    notCounted(w);
    const { code, io } = await summary(w, before('pass', false));
    expect(code).toBe(EXIT.ok);
    expect(w.json('night.json')).toMatchObject({ result: 'not-counted', notCounted: true });
    expect(io.output()).toContain('::warning::The night on main: NOT COUNTED.');
    expect(w.summary()).toContain(`| not counted | ${DEPLOY} | none |`);
  });

  it('a second not counted night in a row fails', async () => {
    const w = world({});
    notCounted(w);
    const { code, io } = await summary(w, before('not-counted', true));
    expect(code).toBe(EXIT.error);
    expect(w.json('night.json')).toMatchObject({ result: 'fail', notCounted: true });
    expect(io.output()).toContain('::error::The night on main: FAIL.');
  });

  it('a failed job fails the night, with the open issue of its lane', async () => {
    const w = world({
      jobs: withJob('staging / checks (live)', 'failure'),
      issues: [{ number: 7, title: '[nightly] live: leaving Walk', url: 'u/7' }],
    });
    expect((await summary(w)).code).toBe(EXIT.error);
    expect(w.summary()).toContain('| **FAIL** | failure: see its job | [#7](u/7) |');
  });

  it('a previous file that is no result counts as no night before', async () => {
    const w = world({});
    notCounted(w);
    w.put('previous/night.json', '{"result":"not-counted"');
    const { code } = await w.run(
      'summary',
      '--lanes',
      w.file('lanes'),
      '--record',
      w.file('night.json'),
      '--previous',
      w.file('previous/night.json'),
    );
    expect(code).toBe(EXIT.ok);
    expect(w.json('night.json')).toMatchObject({ result: 'not-counted' });
  });

  it('fails when the jobs cannot be listed, and still records that', async () => {
    const w = world({ jobs: new Error('HTTP 502') });
    expect((await summary(w)).code).toBe(EXIT.error);
    expect(w.json('night.json')).toMatchObject({ result: 'fail', rows: [] });
    expect(w.summary()).toContain('The jobs of run 42 could not be listed');
  });

  it('on a branch the lanes on staging are not run, and the night can pass on its code lanes', async () => {
    const w = world({
      jobs: [job('staging', 'skipped'), job('properties'), job('mutation (web-save)')],
      env: { GITHUB_REF_NAME: 'fix/x' },
    });
    expect((await summary(w)).code).toBe(EXIT.ok);
    expect(w.summary()).toContain('### The night on `fix/x`: pass');
    expect(w.summary()).toContain('| not run | dispatched on fix/x');
  });

  it('refuses arguments it does not know', async () => {
    const w = world({});
    expect((await w.run('summary', '--lanes', w.file('lanes'))).code).toBe(EXIT.usage);
    expect((await w.run('nights')).code).toBe(EXIT.usage);
    expect((await w.run('lane', '--check', 'x', '--dir', 'x', '--out', 'x')).code).toBe(EXIT.usage);
  });
});
