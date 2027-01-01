import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { findings, jobs, LONGER, main, MOST_MINUTES } from './check-timeouts.mjs';

const workflow = (...jobTexts) =>
  ['name: CI', '', 'on:', '  push:', '', 'jobs:', ...jobTexts, ''].join('\n');
const job = (name, ...keys) =>
  [`  ${name}:`, '    runs-on: ubuntu-latest', ...keys, '    steps:', '      - run: echo'].join(
    '\n',
  );

const run = (texts) => {
  const errors = [];
  const logs = [];
  const status = main({
    files: Object.keys(texts),
    read: (file) => texts[file],
    error: (line) => errors.push(line),
    log: (line) => logs.push(line),
  });
  return { status, errors: errors.join('\n'), logs: logs.join('\n') };
};

describe('the jobs of a workflow', () => {
  it('lists every job with its line and its timeout', () => {
    const text = workflow(job('check', '    timeout-minutes: 30'), job('deploy'));
    assert.deepEqual(jobs(text), [
      { name: 'check', line: 7, timeout: '30' },
      { name: 'deploy', line: 12, timeout: undefined },
    ]);
  });

  it('reads a timeout written after the steps, with a comment', () => {
    const text = workflow(
      ['  late:', '    steps:', '      - run: echo', '    timeout-minutes: 12 # short'].join('\n'),
    );
    assert.deepEqual(jobs(text), [{ name: 'late', line: 7, timeout: '12' }]);
  });

  it("does not take a step's timeout for the job's", () => {
    const text = workflow(
      ['  stepped:', '    steps:', '      - run: echo', '        timeout-minutes: 5'].join('\n'),
    );
    assert.deepEqual(jobs(text), [{ name: 'stepped', line: 7, timeout: undefined }]);
  });

  it('takes nothing outside jobs for a job', () => {
    const text = `${workflow(job('one', '    timeout-minutes: 10'))}\nenv:\n  timeout-minutes: 99\n`;
    assert.deepEqual(
      jobs(text).map(({ name }) => name),
      ['one'],
    );
  });
});

describe('the findings', () => {
  it('has none at the limit', () => {
    assert.deepEqual(
      findings('ci.yml', workflow(job('check', `    timeout-minutes: ${MOST_MINUTES}`))),
      [],
    );
  });

  it('names a job without a timeout', () => {
    assert.deepEqual(findings('ci.yml', workflow(job('check'))), [
      'ci.yml:7  the job check has no timeout-minutes',
    ]);
  });

  it('names a job that may run longer than the limit', () => {
    assert.deepEqual(findings('ci.yml', workflow(job('checks', '    timeout-minutes: 90'))), [
      'ci.yml:7  the job checks has timeout-minutes: 90',
    ]);
  });

  it('refuses zero and what is no plain number', () => {
    assert.equal(findings('ci.yml', workflow(job('zero', '    timeout-minutes: 0'))).length, 1);
    assert.match(
      findings('ci.yml', workflow(job('expr', '    timeout-minutes: ${{ inputs.minutes }}')))[0],
      /not a plain number/,
    );
    assert.equal(findings('ci.yml', workflow(job('half', '    timeout-minutes: 7.5'))).length, 1);
    assert.match(
      findings('ci.yml', workflow(job('other', '    timeout-minutes: ${{ matrix.minutes }}')))[0],
      /not a plain number/,
    );
  });

  it("takes a planned matrix's timeout, which its plan keeps within the limit", () => {
    assert.deepEqual(
      findings('ci.yml', workflow(job('measure', '    timeout-minutes: ${{ matrix.timeout }}'))),
      [],
    );
  });
});

describe('the check', () => {
  it('passes when every job of every workflow stops in time', () => {
    const result = run({
      'a.yml': workflow(
        job('one', '    timeout-minutes: 30'),
        job('two', '    timeout-minutes: 5'),
      ),
      'b.yml': workflow(job('three', '    timeout-minutes: 15')),
    });
    assert.equal(result.status, 0);
    assert.match(result.logs, /3 jobs/);
  });

  it('fails on one job without a timeout among good ones, and says what to do', () => {
    const result = run({
      'a.yml': workflow(job('one', '    timeout-minutes: 30')),
      'b.yml': workflow(job('three')),
    });
    assert.equal(result.status, 1);
    assert.match(result.errors, /b\.yml:7 {2}the job three has no timeout-minutes/);
    assert.match(result.errors, /split it into shards/);
  });

  it('cannot tell when it finds no job', () => {
    assert.equal(run({ 'a.yml': 'name: CI\n' }).status, 2);
  });

  it('checks jobs inside a local reusable workflow without requiring a timeout on its call', () => {
    const result = run({
      'ci.yml': workflow('  checks:\n    uses: ./.github/workflows/checks.yml'),
      'checks.yml': workflow(job('actual-runner')),
    });
    assert.equal(result.status, 1);
    assert.match(result.errors, /checks\.yml:7 {2}the job actual-runner has no timeout-minutes/);
    assert.doesNotMatch(result.errors, /ci\.yml/);
  });

  it('gives the one job it names, with a reason, its longer limit and no more, and no other job', () => {
    const file = '.github/workflows/environment-checks.yml';
    const { minutes, why } = LONGER[`${file}#preview`];
    assert.ok(minutes > MOST_MINUTES && why.length > 0);
    assert.deepEqual(
      findings(file, workflow(job('preview', `    timeout-minutes: ${minutes}`))),
      [],
    );
    assert.deepEqual(
      findings(file, workflow(job('preview', `    timeout-minutes: ${minutes + 1}`))),
      [`${file}:7  the job preview has timeout-minutes: ${minutes + 1}`],
    );
    assert.deepEqual(findings(file, workflow(job('perf', `    timeout-minutes: ${minutes}`))), [
      `${file}:7  the job perf has timeout-minutes: ${minutes}`,
    ]);
    assert.deepEqual(
      findings('ci.yml', workflow(job('preview', `    timeout-minutes: ${minutes}`))),
      [`ci.yml:7  the job preview has timeout-minutes: ${minutes}`],
    );
  });

  it("holds for this repository's workflows", () => {
    const errors = [];
    assert.equal(main({ error: (line) => errors.push(line), log: () => {} }), 0, errors.join('\n'));
  });
});
