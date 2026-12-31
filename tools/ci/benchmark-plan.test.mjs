import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  baseline,
  COMPARE_SETUP_MINUTES,
  jobMinutes,
  main,
  matrixOf,
  plan,
  SETUP_MINUTES,
} from './benchmark-plan.mjs';
import { runLimitSeconds } from '../../.claude/skills/my-home-environments/scripts/benchmark-job.mjs';
import { MOST_MINUTES } from './check-timeouts.mjs';

const LIMITS = JSON.parse(
  readFileSync(
    new URL(
      '../../.claude/skills/my-home-environments/scripts/benchmark-limits.json',
      import.meta.url,
    ),
    'utf8',
  ),
);
const limitSeconds = (/** @type {{ scenes: string }} */ job) =>
  runLimitSeconds(LIMITS, { scenes: job.scenes.split(','), runSeconds: 12, soakSeconds: 0 });

const DEFAULTS = { RUNS: '3', RUN_SECONDS: '12', SOAK_SECONDS: '0', WHAT_IFS: 'false' };
const names = (env) => plan({ ...DEFAULTS, ...env }).jobs.map((job) => job.job);

describe('the jobs of a benchmark run', () => {
  it('are the four of a device and a tier with the defaults, each with its tier\u2019s three scenes', () => {
    const { jobs, runs, runSeconds, soakSeconds, whatIfs } = plan(DEFAULTS);
    assert.deepEqual(
      { runs, runSeconds, soakSeconds, whatIfs },
      { runs: 3, runSeconds: 12, soakSeconds: 0, whatIfs: false },
    );
    assert.deepEqual(jobs, [
      {
        job: 'desktop-fast',
        device: 'desktop',
        scenes: 'fast-first,fast-house,fast-walk',
        runs: 3,
        timeout: 22,
      },
      {
        job: 'desktop-beautiful',
        device: 'desktop',
        scenes: 'beautiful-first,beautiful-house,beautiful-walk',
        runs: 3,
        timeout: 22,
      },
      {
        job: 'phone-fast',
        device: 'phone',
        scenes: 'fast-first,fast-house,fast-walk',
        runs: 3,
        timeout: 22,
      },
      {
        job: 'phone-beautiful',
        device: 'phone',
        scenes: 'beautiful-first,beautiful-house,beautiful-walk',
        runs: 3,
        timeout: 22,
      },
    ]);
  });

  it('add the what-ifs of each device, and the soak on the phone when it has seconds', () => {
    const four = ['desktop-fast', 'desktop-beautiful', 'phone-fast', 'phone-beautiful'];
    const whatIfs = [
      'desktop-what-ifs',
      'desktop-walk-what-ifs',
      'phone-what-ifs',
      'phone-walk-what-ifs',
    ];
    assert.deepEqual(names({ WHAT_IFS: 'true' }), [...four, ...whatIfs]);
    assert.deepEqual(names({ SOAK_SECONDS: '30' }), [...four, 'phone-soak']);
    assert.deepEqual(names({ WHAT_IFS: 'true', SOAK_SECONDS: '30' }), [
      ...four,
      ...whatIfs,
      'phone-soak',
    ]);
    const extra = plan({ ...DEFAULTS, WHAT_IFS: 'true', SOAK_SECONDS: '30' }).jobs.slice(4);
    assert.deepEqual(
      extra.map(({ device, scenes, runs }) => `${device} ${scenes} ${runs}`),
      [
        'desktop what-ifs 1',
        'desktop walk-what-ifs 1',
        'phone what-ifs 1',
        'phone walk-what-ifs 1',
        'phone soak 1',
      ],
    );
  });

  it('make the what-ifs and the soak once, whatever the runs of the others', () => {
    const { jobs } = plan({ ...DEFAULTS, RUNS: '4', WHAT_IFS: 'true', SOAK_SECONDS: '600' });
    assert.deepEqual(
      jobs.map((job) => `${job.job} ${job.runs}`),
      [
        'desktop-fast 4',
        'desktop-beautiful 4',
        'phone-fast 4',
        'phone-beautiful 4',
        'desktop-what-ifs 1',
        'desktop-walk-what-ifs 1',
        'phone-what-ifs 1',
        'phone-walk-what-ifs 1',
        'phone-soak 1',
      ],
    );
  });

  it('give each job its timeout: the set-up, and each of its runs at its limit', () => {
    const timeouts = (env) =>
      Object.fromEntries(plan({ ...DEFAULTS, ...env }).jobs.map((job) => [job.job, job.timeout]));
    assert.deepEqual(timeouts({ WHAT_IFS: 'true', SOAK_SECONDS: '600' }), {
      'desktop-fast': 22,
      'desktop-beautiful': 22,
      'phone-fast': 22,
      'phone-beautiful': 22,
      'desktop-what-ifs': 19,
      'desktop-walk-what-ifs': 19,
      'phone-what-ifs': 19,
      'phone-walk-what-ifs': 19,
      'phone-soak': 19,
    });
    assert.equal(timeouts({ RUNS: '4' })['phone-beautiful'], 27);
    for (const runs of ['1', '2', '3', '4'])
      assert.ok(
        Object.values(timeouts({ RUNS: runs, WHAT_IFS: 'true', SOAK_SECONDS: '600' })).every(
          (minutes) => minutes <= MOST_MINUTES,
        ),
        runs,
      );
    assert.equal(
      timeouts({ RUNS: '1', RUN_SECONDS: '30', WHAT_IFS: 'true' })['phone-what-ifs'],
      26,
    );
    for (const job of plan({ ...DEFAULTS, RUNS: '2', RUN_SECONDS: '30', WHAT_IFS: 'true' }).jobs)
      assert.equal(job.timeout, jobMinutes(job, { runSeconds: 30, soakSeconds: 0 }), job.job);
    assert.ok(
      jobMinutes({ scenes: 'soak', runs: 1 }, { runSeconds: 12, soakSeconds: 600 }) >
        SETUP_MINUTES + 10,
    );
    const { include } = JSON.parse(matrixOf(plan({ ...DEFAULTS, SOAK_SECONDS: '600' }).jobs));
    assert.ok(include.every(({ timeout }) => timeout >= 1 && timeout <= MOST_MINUTES));
  });

  it('refuse a job whose timeout would pass the most a job may run, and name it', () => {
    assert.throws(
      () => plan({ ...DEFAULTS, RUNS: '5', RUN_SECONDS: '30' }),
      new RegExp(
        `desktop-fast could take 35 min, .*phone-beautiful could take 35 min, more than the ${MOST_MINUTES} a job may run: ask for fewer runs or shorter ones`,
      ),
    );
    assert.equal(plan({ ...DEFAULTS, RUNS: '4', RUN_SECONDS: '30' }).jobs[0].timeout, 29);
    assert.throws(
      () => plan({ ...DEFAULTS, RUNS: '5' }),
      /desktop-beautiful could take 32 min, .*more than the 30 a job may run/,
    );
  });

  it('plan interleaved runs of both commits with compare-to, the walk in a job of its own', () => {
    const compared = plan({ ...DEFAULTS, COMPARE_TO: 'develop', HEAD: 'feat/x' });
    assert.equal(compared.compareTo, 'develop');
    assert.deepEqual(compared.sides, [
      { side: 'head', ref: 'feat/x' },
      { side: 'base', ref: 'develop' },
    ]);
    assert.deepEqual(
      compared.jobs.map(({ job, scenes, runs, compare, timeout }) => [
        job,
        scenes,
        runs,
        compare,
        timeout,
      ]),
      [
        ['desktop-fast', 'fast-first,fast-house', 3, true, 23],
        ['desktop-fast-walk', 'fast-walk', 3, true, 25],
        ['desktop-beautiful', 'beautiful-first,beautiful-house', 3, true, 23],
        ['desktop-beautiful-walk', 'beautiful-walk', 3, true, 25],
        ['phone-fast', 'fast-first,fast-house', 3, true, 23],
        ['phone-fast-walk', 'fast-walk', 3, true, 25],
        ['phone-beautiful', 'beautiful-first,beautiful-house', 3, true, 23],
        ['phone-beautiful-walk', 'beautiful-walk', 3, true, 25],
      ],
    );
    const walk = compared.jobs[1];
    assert.ok(walk);
    assert.equal(
      walk.timeout,
      Math.ceil(SETUP_MINUTES + COMPARE_SETUP_MINUTES + (2 * 3 * limitSeconds(walk)) / 60),
    );
    const withWhatIfs = plan({ ...DEFAULTS, COMPARE_TO: 'abc1234', WHAT_IFS: 'true' }).jobs;
    assert.deepEqual(
      withWhatIfs.filter((job) => !job.compare).map(({ job, timeout }) => [job, timeout]),
      [
        ['desktop-what-ifs', 19],
        ['desktop-walk-what-ifs', 19],
        ['phone-what-ifs', 19],
        ['phone-walk-what-ifs', 19],
      ],
    );
    assert.equal(plan({ ...DEFAULTS, COMPARE_TO: 'develop', RUNS: '4' }).jobs[1]?.timeout, 30);
    assert.throws(
      () => plan({ ...DEFAULTS, COMPARE_TO: 'develop', RUNS: '5' }),
      /desktop-fast-walk could take 36 min, .*2 for the second cluster and each run's limit of benchmark-limits\.json, twice/,
    );
  });

  it('measure the head alone, on the run’s own commit, without compare-to', () => {
    const { sides, jobs } = plan(DEFAULTS);
    assert.deepEqual(sides, [{ side: 'head', ref: '' }]);
    assert.ok(jobs.every((job) => !('compare' in job)));
  });

  it('refuse a compare-to or a head that is not a ref', () => {
    for (const wrong of ['-x', 'a..b', 'a b', '$(id)', 'x'.repeat(101)]) {
      assert.throws(
        () => plan({ ...DEFAULTS, COMPARE_TO: wrong }),
        /compare-to is a branch, a tag or a commit/,
      );
      assert.throws(
        () => plan({ ...DEFAULTS, HEAD: wrong }),
        /head is a branch, a tag or a commit/,
      );
    }
    assert.equal(plan({ ...DEFAULTS, COMPARE_TO: ' 2bfa6b33 ' }).compareTo, '2bfa6b33');
  });

  it('refuse an input out of its range, before anything is built', () => {
    for (const [env, message] of [
      [{ RUNS: '0' }, /runs is a whole number from 1 to 5/],
      [{ RUNS: '6' }, /runs is a whole number from 1 to 5/],
      [{ RUNS: '2.5' }, /runs is a whole number/],
      [{ RUN_SECONDS: '31' }, /run-seconds is a whole number from 1 to 30/],
      [{ SOAK_SECONDS: '601' }, /soak-seconds is a whole number from 0 to 600/],
      [{ SOAK_SECONDS: '' }, /soak-seconds is a whole number/],
      [{ WHAT_IFS: 'yes' }, /what-ifs is true or false/],
    ])
      assert.throws(() => plan({ ...DEFAULTS, ...env }), message);
  });

  it('are the include list of a matrix, written to the step output', () => {
    const { jobs } = plan(DEFAULTS);
    assert.deepEqual(JSON.parse(matrixOf(jobs)), { include: jobs });
    const dir = mkdtempSync(path.join(tmpdir(), 'benchmark-plan-'));
    const out = path.join(dir, 'output');
    const logged = console.log;
    console.log = () => {};
    try {
      assert.equal(main(['matrix'], { ...DEFAULTS, GITHUB_OUTPUT: out }), 0);
      assert.equal(main(['matrix'], { ...DEFAULTS, RUNS: '9', GITHUB_OUTPUT: out }), 1);
    } finally {
      console.log = logged;
    }
    const [line] = readFileSync(out, 'utf8').trim().split('\n');
    assert.deepEqual(JSON.parse(line?.replace(/^matrix=/, '') ?? ''), { include: jobs });
  });
});

describe('the baseline of a benchmark run', () => {
  const env = {
    GITHUB_REPOSITORY: 'o/r',
    GITHUB_RUN_ID: '300',
    BASELINE_DIR: 'base',
    BASELINE_RUN: '',
  };
  const sha = (run) => String(run).repeat(40).slice(0, 40);
  const fake = ({
    listed = `300 ${sha(3)}\n200 ${sha(2)}\n100 ${sha(1)}\n`,
    listOk = true,
    download = true,
    file = true,
    measured = (run) => ({ commit: sha(String(run)[0]) }),
  } = {}) => {
    const calls = [];
    const warnings = [];
    return {
      calls,
      warnings,
      deps: {
        gh: (args) => {
          calls.push(args.join(' '));
          if (args[1] === 'list') return { ok: listOk, stdout: listOk ? listed : '', stderr: 'no' };
          return { ok: download, stdout: '', stderr: download ? '' : 'no artifact' };
        },
        exists: () => file,
        read: (path) => JSON.stringify(measured(path.split(/[\\/]/).at(-2))),
        warn: (line) => warnings.push(line),
      },
    };
  };

  it('is the last successful run on develop other than this one, its artifact benchmark', () => {
    const { calls, deps, warnings } = fake();
    assert.deepEqual(baseline(env, deps), {
      run: '200',
      file: path.join('base', '200', 'benchmark.json'),
    });
    assert.equal(
      calls[0],
      'run list --repo o/r --workflow benchmark.yml --branch develop --status success --limit 20 --json databaseId,headSha --jq .[] | "\\(.databaseId) \\(.headSha)"',
    );
    assert.equal(
      calls[1],
      `run download 200 --repo o/r --name benchmark --dir ${path.join('base', '200')}`,
    );
    assert.deepEqual(warnings, []);
  });

  it('leaves out a run that compared two commits or measured another than its own, and says so', () => {
    for (const measured of [
      (run) => ({ commit: sha(String(run)[0]), ...(run === '200' && { comparison: [] }) }),
      (run) => ({ commit: run === '200' ? sha(9) : sha(String(run)[0]) }),
    ]) {
      const { calls, deps, warnings } = fake({ measured });
      assert.deepEqual(baseline(env, deps), {
        run: '100',
        file: path.join('base', '100', 'benchmark.json'),
      });
      assert.equal(calls.length, 3);
      assert.deepEqual(warnings, [
        'left out as a baseline: the run 200, which measured another commit than its own or compared two (compare-to, head)',
      ]);
    }
    const { deps, warnings } = fake({ measured: () => ({ commit: sha(9) }) });
    assert.deepEqual(baseline(env, deps), { run: '', file: '' });
    assert.deepEqual(warnings, [
      'left out as a baseline: the runs 200, 100, which measured another commit than its own or compared two (compare-to, head)',
    ]);
  });

  it('is the run asked for, without a look at the list', () => {
    const { calls, deps } = fake();
    assert.deepEqual(baseline({ ...env, BASELINE_RUN: ' 123 ' }, deps), {
      run: '123',
      file: path.join('base', 'benchmark.json'),
    });
    assert.deepEqual(calls, ['run download 123 --repo o/r --name benchmark --dir base']);
  });

  it('is none, silently, when no other run of develop succeeded', () => {
    for (const listed of ['', `300 ${sha(3)}\n`]) {
      const { calls, deps, warnings } = fake({ listed });
      assert.deepEqual(baseline(env, deps), { run: '', file: '' });
      assert.equal(calls.length, 1);
      assert.deepEqual(warnings, []);
    }
  });

  it('is none, with a warning and never a failure, when it cannot be had', () => {
    const cases = [
      [{ listOk: false }, env, /could not list the runs of benchmark\.yml on develop/],
      [{ download: false }, env, /the run 200 has no artifact benchmark.*no artifact/],
      [{ file: false }, env, /the run 200 has no artifact benchmark with a benchmark\.json/],
      [{}, { ...env, BASELINE_RUN: 'last' }, /baseline-run is the id of a run, not 'last'/],
    ];
    for (const [options, given, message] of cases) {
      const { deps, warnings } = fake(options);
      assert.deepEqual(baseline(given, deps), { run: '', file: '' });
      assert.equal(warnings.length, 1);
      assert.match(warnings[0], message);
    }
  });
});
