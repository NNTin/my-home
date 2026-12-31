import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  baseline,
  JOB_MINUTES,
  jobMinutes,
  main,
  matrixOf,
  plan,
  SETUP_MINUTES,
} from './benchmark-plan.mjs';

const DEFAULTS = { RUNS: '3', RUN_SECONDS: '4', SOAK_SECONDS: '0', WHAT_IFS: 'false' };
const names = (env) => plan({ ...DEFAULTS, ...env }).jobs.map((job) => job.job);

describe('the jobs of a benchmark run', () => {
  it('are the four of a device and a tier with the defaults, each with its tier\u2019s three scenes', () => {
    const { jobs, runs, runSeconds, soakSeconds, whatIfs } = plan(DEFAULTS);
    assert.deepEqual(
      { runs, runSeconds, soakSeconds, whatIfs },
      { runs: 3, runSeconds: 4, soakSeconds: 0, whatIfs: false },
    );
    assert.deepEqual(jobs, [
      {
        job: 'desktop-fast',
        device: 'desktop',
        scenes: 'fast-first,fast-house,fast-walk',
        runs: 3,
      },
      {
        job: 'desktop-beautiful',
        device: 'desktop',
        scenes: 'beautiful-first,beautiful-house,beautiful-walk',
        runs: 3,
      },
      { job: 'phone-fast', device: 'phone', scenes: 'fast-first,fast-house,fast-walk', runs: 3 },
      {
        job: 'phone-beautiful',
        device: 'phone',
        scenes: 'beautiful-first,beautiful-house,beautiful-walk',
        runs: 3,
      },
    ]);
  });

  it('add the what-ifs of each device, and the soak on the phone when it has seconds', () => {
    const four = ['desktop-fast', 'desktop-beautiful', 'phone-fast', 'phone-beautiful'];
    assert.deepEqual(names({ WHAT_IFS: 'true' }), [...four, 'desktop-what-ifs', 'phone-what-ifs']);
    assert.deepEqual(names({ SOAK_SECONDS: '30' }), [...four, 'phone-soak']);
    assert.deepEqual(names({ WHAT_IFS: 'true', SOAK_SECONDS: '30' }), [
      ...four,
      'desktop-what-ifs',
      'phone-what-ifs',
      'phone-soak',
    ]);
    const extra = plan({ ...DEFAULTS, WHAT_IFS: 'true', SOAK_SECONDS: '30' }).jobs.slice(4);
    assert.deepEqual(
      extra.map(({ device, scenes, runs }) => `${device} ${scenes} ${runs}`),
      ['desktop what-ifs 1', 'phone what-ifs 1', 'phone soak 1'],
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
        'phone-what-ifs 1',
        'phone-soak 1',
      ],
    );
  });

  it('refuse a job that could outlast its timeout, and let every job of the defaults fit', () => {
    const lengths = { runSeconds: 4, soakSeconds: 0 };
    for (const job of plan({ ...DEFAULTS, WHAT_IFS: 'true', SOAK_SECONDS: '600' }).jobs)
      assert.ok(jobMinutes(job, { ...lengths, soakSeconds: 600 }) <= JOB_MINUTES, job.job);
    const soak = plan({ ...DEFAULTS, SOAK_SECONDS: '600' }).jobs.at(-1);
    assert.ok(soak && jobMinutes(soak, { runSeconds: 4, soakSeconds: 600 }) > SETUP_MINUTES + 10);
    assert.throws(
      () => plan({ ...DEFAULTS, RUNS: '5', RUN_SECONDS: '30' }),
      /desktop-fast could take \d+ min, .*more than a job's 25: ask for fewer runs or shorter ones/,
    );
    assert.throws(() => plan({ ...DEFAULTS, RUNS: '5' }), /phone-beautiful could take 26 min/);
    assert.equal(
      plan({ ...DEFAULTS, RUNS: '1', WHAT_IFS: 'true', RUN_SECONDS: '30' }).jobs.length,
      6,
    );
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
  const fake = ({
    listed = '300\n200\n100\n',
    listOk = true,
    download = true,
    file = true,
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
        warn: (line) => warnings.push(line),
      },
    };
  };

  it('is the last successful run on develop other than this one, its artifact benchmark', () => {
    const { calls, deps, warnings } = fake();
    assert.deepEqual(baseline(env, deps), {
      run: '200',
      file: path.join('base', 'benchmark.json'),
    });
    assert.equal(
      calls[0],
      'run list --repo o/r --workflow benchmark.yml --branch develop --status success --limit 20 --json databaseId --jq .[].databaseId',
    );
    assert.equal(calls[1], 'run download 200 --repo o/r --name benchmark --dir base');
    assert.deepEqual(warnings, []);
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
    for (const listed of ['', '300\n']) {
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
