import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import {
  exitCode,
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
      device: 'phone',
      scenes: SCENES,
      runs: 3,
      runSeconds: 4,
      soakSeconds: 0,
      out: '/tmp/job',
    });
    assert.deepEqual(
      parseBenchmarkArgs(args(['--runs=5', '--run-seconds', '30', '--soak-seconds', '600'])),
      {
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
  });

  it('opens the measuring page with its scenes, its lengths and the home', () => {
    const path = measurePath({ scenes: SCENES, runSeconds: 4, soakSeconds: 0 }, 'h1');
    assert.equal(
      path,
      '/?perf=measure&scenes=fast-house%2Cbeautiful-walk%2Csoak&run=4&soak=0&home=h1',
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
    assert.equal(runLimitSeconds(LIMITS, fast), 2 * LIMITS.load + 3 * (LIMITS.run + 4));
    assert.equal(runLimitSeconds(LIMITS, fast, 2), 2 * runLimitSeconds(LIMITS, fast));
    const soak = { scenes: ['soak'], runSeconds: 4, soakSeconds: 120 };
    assert.equal(runLimitSeconds(LIMITS, soak), LIMITS.load + 2 * (LIMITS.run + 4) + 120);
  });

  it('names the run, its scenes and where the page was when it ran over', () => {
    assert.equal(
      overRun(2, { runs: 3, scenes: SCENES }, 228, 'Part 1 of 2. Run 2 of 3…'),
      'run 2 of 3 (scenes fast-house, beautiful-walk, soak) ran over its 228 s at "Part 1 of 2. Run 2 of 3…" (benchmark-limits.json)',
    );
  });
});

describe('the record of a benchmark job', () => {
  const options = parseBenchmarkArgs(args(['--runs', '2']));
  const reference = { before: [2.1, 2.2], after: [2.3, 2.4] };

  it('keeps the data of complete runs, the reference times and the commit, and passes', () => {
    const runs = [1, 2].map((run) => runRecord(run, SCENES, { table, data, seconds: 61.24 }));
    const job = jobRecord({ options, runs, reference });
    assert.equal(job.ok, true);
    assert.equal(exitCode(job), 0);
    assert.deepEqual(
      { ...job, runs: undefined },
      {
        device: 'phone',
        scenes: SCENES,
        inputs: { runs: 2, runSeconds: 4, soakSeconds: 0 },
        commit: '54d226d2aaaa',
        reference,
        runs: undefined,
        errors: [],
        problems: [],
        ok: true,
      },
    );
    assert.deepEqual(job.runs[0], {
      run: 1,
      seconds: 61.2,
      complete: true,
      errors: [],
      problems: [],
      data: JSON.parse(data),
    });
  });

  it('fails for an incomplete page, a page error or a page that did not load, never for a number', () => {
    const slow = data.replace('"frameMs":[16,17,16,18,40]', '"frameMs":[900,950,1000]');
    assert.notEqual(slow, data);
    const runs = [
      runRecord(1, SCENES, { table: table.replace('| Scenes |', '| Scene |'), data, seconds: 1 }),
      runRecord(2, SCENES, { table, data: slow, errors: ['boom'], seconds: 1 }),
    ];
    const job = jobRecord({ options, runs, reference });
    assert.equal(job.ok, false);
    assert.equal(exitCode(job), 1);
    assert.ok(
      job.problems.some((problem) => problem.startsWith('run 1: ') && problem.includes('"Scenes')),
    );
    assert.deepEqual(
      job.problems.filter((p) => p.startsWith('run 2: ')),
      ['run 2: page error: boom'],
    );
    assert.deepEqual(job.errors, [{ run: 2, error: 'boom' }]);

    const failed = runRecord(1, SCENES, {
      failure: 'the page did not load or finish: timeout',
      seconds: 60,
    });
    assert.deepEqual(failed.problems, ['the page did not load or finish: timeout']);
    assert.equal(failed.complete, false);
    assert.equal(jobRecord({ options, runs: [failed], reference }).ok, false);
  });

  it('fails for data that does not parse or holds other scenes, and for runs it does not have', () => {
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
    const one = [runRecord(1, SCENES, { table, data, seconds: 1 })];
    assert.equal(jobRecord({ options, runs: one, reference }).ok, false);
    assert.equal(
      jobRecord({ options, runs: [], reference, problems: ['no home'] }).problems[0],
      'no home',
    );
  });
});
