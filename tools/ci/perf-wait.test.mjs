// @ts-check
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { main, openPerf } from './perf-wait.mjs';

/** @param {string} name @param {string} status */
const job = (name, status) => ({ name: `environment-checks / ${name}`, status });
/** @param {ReturnType<typeof job>[]} list */
const listed = (...list) => JSON.stringify({ jobs: list });

/** @param {(string | null)[]} answers @param {Record<string, string>} [env] */
async function wait(answers, env = {}) {
  /** @type {string[]} */
  const asked = [];
  /** @type {string[]} */
  const out = [];
  let clock = 0;
  let polls = 0;
  const code = await main(
    [],
    { GITHUB_REPOSITORY: 'o/r', RUN_ID: '7', RUN_ATTEMPT: '2', ...env },
    {
      gh: (path) => {
        asked.push(path);
        return answers[Math.min(polls++, answers.length - 1)] ?? null;
      },
      now: () => clock,
      sleep: async (seconds) => {
        clock += seconds;
      },
      out: (line) => out.push(line),
    },
  );
  return { code, out: out.join('\n'), asked, polls };
}

describe('perf-wait', () => {
  it("waits on the check's runner until both of perf's shards have finished, whatever their result", async () => {
    const waited = await wait([
      listed(
        job('staging-checks (perf 1/2)', 'queued'),
        job('staging-checks (light 1/4)', 'in_progress'),
      ),
      listed(
        job('staging-checks (perf 1/2)', 'in_progress'),
        job('staging-checks (perf 2/2)', 'in_progress'),
      ),
      listed(
        job('staging-checks (perf 1/2)', 'completed'),
        job('staging-checks (perf 2/2)', 'in_progress'),
      ),
      listed(
        job('staging-checks (perf 1/2)', 'completed'),
        job('staging-checks (perf 2/2)', 'completed'),
      ),
    ]);
    assert.equal(waited.code, 0, waited.out);
    assert.equal(waited.polls, 4);
    assert.match(
      waited.out,
      /^waiting for staging-checks \(perf 1\/2\), staging-checks \(perf 2\/2\) \(not listed yet\)$/m,
    );
    assert.match(
      waited.out,
      /^waiting for staging-checks \(perf 1\/2\), staging-checks \(perf 2\/2\)$/m,
    );
    assert.match(waited.out, /^waiting for staging-checks \(perf 2\/2\)$/m);
    assert.match(waited.out, /perf's shards have finished: the check starts after 30 s/);
    assert.equal(waited.asked[0], 'repos/o/r/actions/runs/7/attempts/2/jobs?per_page=100');
  });

  it('waits for a shard GitHub has not listed yet, as between perf 1/2 finishing and 2/2 starting on staging', async () => {
    const waited = await wait([
      listed(job('staging-checks (perf 1/2)', 'in_progress')),
      listed(job('staging-checks (perf 1/2)', 'completed')),
      listed(
        job('staging-checks (perf 1/2)', 'completed'),
        job('staging-checks (perf 2/2)', 'queued'),
      ),
      listed(
        job('staging-checks (perf 1/2)', 'completed'),
        job('staging-checks (perf 2/2)', 'completed'),
      ),
    ]);
    assert.equal(waited.code, 0, waited.out);
    assert.equal(waited.polls, 4);
    assert.match(
      waited.out,
      /^waiting for staging-checks \(perf 1\/2\), staging-checks \(perf 2\/2\) \(not listed yet\)$/m,
    );
    assert.match(waited.out, /^waiting for staging-checks \(perf 2\/2\) \(not listed yet\)$/m);
    assert.deepEqual(openPerf({ jobs: [job('staging-checks (perf 2/2)', 'completed')] }), [
      'staging-checks (perf 1/2) (not listed yet)',
    ]);
  });

  it('starts at once when perf finished before, as after a re-run of the failed checks', async () => {
    const waited = await wait([
      listed(
        job('staging-checks (perf 1/2)', 'completed'),
        job('staging-checks (perf 2/2)', 'completed'),
        job('staging-checks (live)', 'in_progress'),
      ),
    ]);
    assert.equal(waited.code, 0);
    assert.equal(waited.polls, 1);
  });

  it('keeps waiting while the jobs cannot be listed, and counts nothing as finished then', async () => {
    const waited = await wait([
      null,
      'not json',
      JSON.stringify({ jobs: [{ name: 1 }] }),
      listed(
        job('staging-checks (perf 1/2)', 'completed'),
        job('staging-checks (perf 2/2)', 'completed'),
      ),
    ]);
    assert.equal(waited.code, 0);
    assert.equal(waited.polls, 4);
    assert.match(waited.out, /the jobs of this attempt could not be listed/);
    assert.equal(openPerf(null), null);
    assert.deepEqual(openPerf({ jobs: [] }), []);
  });

  it('gives up at its own limit with a warning and lets the checks start, which then wait on their runners', async () => {
    const waited = await wait([listed(job('staging-checks (perf 2/2)', 'queued'))], {
      PERF_WAIT_SECONDS: '30',
    });
    assert.equal(waited.code, 0);
    assert.equal(waited.polls, 4);
    assert.match(
      waited.out,
      /^::warning::perf's shards had not finished after 30 s \(waiting for staging-checks \(perf 2\/2\), staging-checks \(perf 1\/2\) \(not listed yet\)\): the checks start/m,
    );
  });

  it('answers --help', async () => {
    /** @type {string[]} */
    const out = [];
    const code = await main(
      ['--help'],
      {},
      {
        gh: () => null,
        now: () => 0,
        sleep: async () => {},
        out: (line) => out.push(line),
      },
    );
    assert.equal(code, 0);
    assert.match(out.join('\n'), /^perf-wait\.mjs\n/);
  });
});
