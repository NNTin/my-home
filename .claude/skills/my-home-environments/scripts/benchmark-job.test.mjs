import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { aggregate } from './benchmark-aggregate.mjs';
import {
  exchangeToken,
  exitCode,
  pairOrder,
  jobName,
  jobRecord,
  loadsOf,
  measurePath,
  overRun,
  parseBenchmarkArgs,
  runLimitSeconds,
  runRecord,
} from './benchmark-job.mjs';

const LIMITS = JSON.parse(readFileSync(new URL('benchmark-limits.json', import.meta.url), 'utf8'));
const fixture = (name) =>
  readFileSync(
    new URL(`../../../../packages/shared/test-fixtures/${name}`, import.meta.url),
    'utf8',
  );
const table = fixture('perf-measure-table-partial.txt');
const data = JSON.stringify(JSON.parse(fixture('perf-measure-data-partial.json')));
const SCENES = ['fast-house', 'beautiful-walk', 'soak'];
const args = (more = []) => [
  '--device',
  'phone',
  '--scenes',
  'soak,fast-house,beautiful-walk',
  '--out',
  '/tmp/job',
  ...more,
];

describe('the arguments of a benchmark job', () => {
  it('reads the device, the scenes in their own order, and the defaults of the inputs', () => {
    assert.deepEqual(parseBenchmarkArgs(args()), {
      job: 'phone-fast-house-beautiful-walk-soak',
      device: 'phone',
      scenes: SCENES,
      runs: 3,
      runSeconds: 4,
      soakSeconds: 0,
      out: '/tmp/job',
    });
    assert.deepEqual(
      parseBenchmarkArgs(
        args(['--runs=5', '--run-seconds', '30', '--soak-seconds', '600', '--job', 'phone-mixed']),
      ),
      {
        job: 'phone-mixed',
        device: 'phone',
        scenes: SCENES,
        runs: 5,
        runSeconds: 30,
        soakSeconds: 600,
        out: '/tmp/job',
      },
    );
  });

  it('refuses a device, a scene or a number it does not take, and a missing value', () => {
    const refused = (given, message) => assert.throws(() => parseBenchmarkArgs(given), message);
    refused(
      ['--device', 'tablet', '--scenes', 'soak', '--out', 'x'],
      /--device is phone or desktop/,
    );
    refused(['--device', 'phone', '--scenes', 'fast-first,slow', '--out', 'x'], /no scene slow/);
    refused(['--device', 'phone', '--scenes', 'soak'], /--out is required/);
    refused(['--scenes', 'soak', '--out', 'x'], /--device is required/);
    refused(args(['--runs', '6']), /--runs is a whole number from 1 to 5/);
    refused(args(['--runs', '0']), /--runs is a whole number from 1 to 5/);
    refused(args(['--run-seconds', '2.5']), /--run-seconds is a whole number from 1 to 30/);
    refused(args(['--soak-seconds', '601']), /--soak-seconds is a whole number from 0 to 600/);
    refused(args(['--runs']), /--runs needs a value/);
    refused(args(['--fast']), /unexpected '--fast'/);
    refused(args(['phone']), /unexpected 'phone'/);
    refused(args(['--job', 'Phone Fast']), /--job is a name of lower-case letters/);
  });

  it('names a job by its device and its tier, scene or scenes', () => {
    assert.equal(jobName('desktop', ['fast-first', 'fast-house', 'fast-walk']), 'desktop-fast');
    assert.equal(
      jobName('phone', ['beautiful-first', 'beautiful-house', 'beautiful-walk']),
      'phone-beautiful',
    );
    assert.equal(jobName('phone', ['what-ifs']), 'phone-what-ifs');
    assert.equal(jobName('phone', ['soak']), 'phone-soak');
    assert.equal(jobName('desktop', ['fast-first', 'soak']), 'desktop-fast-first-soak');
  });

  it('opens the measuring page with its scenes, its lengths and the home', () => {
    const path = measurePath({ scenes: SCENES, runSeconds: 4, soakSeconds: 0 }, 'h1');
    assert.equal(
      path,
      '/?perf=measure&scenes=fast-house%2Cbeautiful-walk%2Csoak&run=4&soak=0&home=h1',
    );
  });
});

describe('the base site of a benchmark job', () => {
  it('takes the origin of the commit to compare with, and refuses anything else', () => {
    assert.equal(
      parseBenchmarkArgs(args(['--base-site', 'http://localhost:8082'])).baseSite,
      'http://localhost:8082',
    );
    assert.equal(
      parseBenchmarkArgs(args(['--base-site=http://localhost:8082/'])).baseSite,
      'http://localhost:8082',
    );
    assert.equal(Object.hasOwn(parseBenchmarkArgs(args()), 'baseSite'), false);
    for (const wrong of ['localhost:8082', 'ftp://localhost', 'http://localhost:8082/x'])
      assert.throws(
        () => parseBenchmarkArgs(args(['--base-site', wrong])),
        /--base-site is an origin/,
      );
  });
});

describe('the order of a pair', () => {
  it('measures the base first in odd runs and the head first in even ones', () => {
    assert.deepEqual(
      [1, 2, 3, 4, 5].map((run) => pairOrder(run).join(' ')),
      ['base head', 'head base', 'base head', 'head base', 'base head'],
    );
  });
});

describe('the site token of the base site', () => {
  const answering = (status, body) => {
    const asked = [];
    const fetchImpl = async (url, init) => {
      asked.push([url, init.method, init.headers.authorization]);
      return new Response(JSON.stringify(body), { status });
    };
    return { asked, fetchImpl };
  };

  it('exchanges the GitHub token for one at the base site itself', async () => {
    const { asked, fetchImpl } = answering(200, { access_token: 'site-1', expires_in: 3600 });
    assert.equal(await exchangeToken('http://localhost:8082', 'gh-1', fetchImpl), 'site-1');
    assert.deepEqual(asked, [['http://localhost:8082/agent-auth/token', 'POST', 'Bearer gh-1']]);
  });

  it('refuses without a GitHub token, and names a site that gives none', async () => {
    await assert.rejects(exchangeToken('http://localhost:8082', ''), /needs GH_TOKEN/);
    const { fetchImpl } = answering(401, { error: 'invalid_token' });
    await assert.rejects(
      exchangeToken('http://localhost:8082', 'gh-1', fetchImpl),
      /http:\/\/localhost:8082 gave no site token: HTTP 401/,
    );
  });
});

describe('the time limit of a run', () => {
  it('allows each load the scenes need, each run on top of its seconds, and the soak', () => {
    assert.equal(loadsOf(['fast-first', 'fast-house', 'fast-walk']), 2);
    assert.equal(loadsOf(['what-ifs']), 2);
    assert.equal(loadsOf(SCENES), 2);
    const fast = {
      scenes: ['fast-first', 'fast-house', 'fast-walk'],
      runSeconds: 4,
      soakSeconds: 0,
    };
    assert.equal(
      runLimitSeconds(LIMITS, fast),
      2 * LIMITS.load + 2 * (LIMITS.run + 4) + LIMITS.run + LIMITS.record,
    );
    assert.equal(runLimitSeconds(LIMITS, fast, 2), 2 * runLimitSeconds(LIMITS, fast));
    const soak = { scenes: ['soak'], runSeconds: 4, soakSeconds: 120 };
    assert.equal(runLimitSeconds(LIMITS, soak), LIMITS.load + 2 * (LIMITS.run + 4) + 120);
  });

  it('allows a walk the most the page records for, as runs.ts records it', () => {
    const page = readFileSync(
      new URL('../../../../apps/web/src/perf-measure/runs.ts', import.meta.url),
      'utf8',
    );
    const most = /const RECORD_MOST_MS = ([\d_]+);/.exec(page)?.[1];
    assert.equal(Number(most?.replaceAll('_', '')), LIMITS.record * 1000);
    const walk = (runSeconds) => ({ scenes: ['beautiful-walk'], runSeconds, soakSeconds: 0 });
    assert.equal(runLimitSeconds(LIMITS, walk(12)), LIMITS.load + LIMITS.run + LIMITS.record);
    assert.ok(LIMITS.record >= 30);
  });

  it('allows the walk what-ifs the walking loads and each walk its record', () => {
    assert.equal(loadsOf(['walk-what-ifs']), 2);
    const walks = { scenes: ['walk-what-ifs'], runSeconds: 12, soakSeconds: 0 };
    assert.equal(
      runLimitSeconds(LIMITS, walks),
      2 * LIMITS.load + 2 * (1 + 2) * (LIMITS.run + LIMITS.record),
    );
    const whatIfs = { scenes: ['what-ifs'], runSeconds: 12, soakSeconds: 0 };
    assert.equal(runLimitSeconds(LIMITS, whatIfs), 2 * LIMITS.load + 20 * (LIMITS.run + 12));
  });

  it('covers the slowest measured job with a sixth of it to spare', () => {
    const beautiful = {
      scenes: ['beautiful-first', 'beautiful-house', 'beautiful-walk'],
      runSeconds: 12,
      soakSeconds: 0,
    };
    const slowestSeconds = 259.9;
    assert.ok(runLimitSeconds(LIMITS, beautiful) >= slowestSeconds * (1 + 1 / 6));
  });

  it('names the run, its scenes and where the page was when it ran over', () => {
    assert.equal(
      overRun(2, { runs: 3, scenes: SCENES }, 228, 'Part 1 of 2. Run 2 of 3…'),
      'run 2 of 3 (scenes fast-house, beautiful-walk, soak) ran over its 228 s at "Part 1 of 2. Run 2 of 3…" (benchmark-limits.json)',
    );
  });
});

describe('the record of a benchmark job', () => {
  const options = parseBenchmarkArgs(args(['--runs', '2', '--job', 'phone-mixed']));
  const reference = { before: [2.1, 2.2, 2.6], after: [2.3, 2.4, 2.5] };
  const page = JSON.parse(data);

  it('keeps the page data of complete runs, the reference times and the commit, and passes', () => {
    const runs = [1, 2].map((run) => runRecord(run, SCENES, { table, data, seconds: 61.24 }));
    const job = jobRecord({ options, runs, reference });
    assert.equal(job.ok, true);
    assert.equal(exitCode(job), 0);
    assert.deepEqual(
      { ...job, runs: undefined },
      {
        job: 'phone-mixed',
        device: 'phone',
        scenes: SCENES,
        inputs: { runs: 2, runSeconds: 4, soakSeconds: 0 },
        commit: '54d226d2aaaa',
        reference: { beforeMs: 2.2, afterMs: 2.4 },
        runs: undefined,
        failed: [],
        errors: [],
        ok: true,
      },
    );
    assert.deepEqual(job.runs[0], {
      run: 1,
      seconds: 61.2,
      context: page.context,
      kept: page.kept,
    });
  });

  it('is a job the summary of the benchmark reads', () => {
    const runs = [1, 2].map((run) => runRecord(run, SCENES, { table, data, seconds: 1 }));
    const job = JSON.parse(JSON.stringify(jobRecord({ options, runs, reference })));
    const benchmark = aggregate([job], { commit: 'abc', branch: 'develop' });
    assert.deepEqual(
      benchmark.scenes.map((scene) => `${scene.device} ${scene.scene}`),
      ['phone fast-house', 'phone beautiful-walk'],
    );
    assert.equal(benchmark.jobs[0].job, 'phone-mixed');
    assert.equal(benchmark.jobs[0].reference.ms, 2.3);
  });

  it('fails for an incomplete page, a page error or a page that did not load, never for a number', () => {
    const slow = data.replace('"frameMs":[16,17,16,18,40]', '"frameMs":[900,950,1000]');
    assert.notEqual(slow, data);
    const runs = [
      runRecord(1, SCENES, { table: table.replace('| Scenes |', '| Scene |'), data, seconds: 1 }),
      runRecord(2, SCENES, { table, data: slow, errors: ['boom'], seconds: 1 }),
      runRecord(3, SCENES, { table, data: slow, seconds: 1 }),
    ];
    const job = jobRecord({ options: { ...options, runs: 3 }, runs, reference });
    assert.equal(job.ok, false);
    assert.equal(exitCode(job), 1);
    assert.ok(job.errors.some((error) => error.startsWith('run 1: ') && error.includes('"Scenes')));
    assert.deepEqual(
      job.errors.filter((error) => error.startsWith('run 2: ')),
      ['run 2: page error: boom'],
    );
    assert.deepEqual(
      job.runs.map((run) => run.run),
      [3],
    );
    assert.deepEqual(
      job.failed.map((run) => run.run),
      [1, 2],
    );
    assert.equal(jobRecord({ options, runs: runs.slice(2), reference }).ok, false);

    const failed = runRecord(1, SCENES, {
      failure: 'the page did not load or finish: timeout',
      seconds: 60,
    });
    assert.deepEqual(failed.problems, ['the page did not load or finish: timeout']);
    assert.equal(failed.complete, false);
    assert.equal(
      jobRecord({ options: { ...options, runs: 1 }, runs: [failed], reference }).ok,
      false,
    );
  });

  it('fails for data that does not parse or holds other scenes, and keeps a job without a run readable', () => {
    assert.deepEqual(runRecord(1, SCENES, { table, data: '{', seconds: 1 }).problems, [
      'gave JSON that does not parse',
    ]);
    assert.deepEqual(runRecord(1, SCENES, { table, seconds: 1 }).problems, ['gave no JSON']);
    const other = runRecord(1, ['fast-house', 'beautiful-walk'], { table, data, seconds: 1 });
    assert.ok(
      other.problems.includes(
        'ran the scenes fast-house, beautiful-walk, soak, not those asked for',
      ),
    );
    const none = jobRecord({ options, runs: [], reference: {}, problems: ['no home'] });
    assert.deepEqual(none.errors, ['no home']);
    assert.deepEqual(none.reference, { beforeMs: null, afterMs: null });
    assert.equal(aggregate([none]).jobs[0].errors.length, 1);
  });
});
