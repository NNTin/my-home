// @ts-check
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { describe, it } from 'node:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { jobs } from './check-timeouts.mjs';
import {
  AFTER_HOLD_SECONDS,
  FIT_FACTOR,
  finished,
  JOB_SECONDS,
  main,
  previewLeft,
  queuedOnly,
  stateOf,
  UNKNOWN,
  waitingFor,
} from './preview-hold.mjs';

const SINCE = '2026-12-02T10:00:00Z';
/**
 * @param {string} name
 * @param {string} status
 * @param {string | null} [conclusion]
 * @param {string | null} [startedAt]
 */
const job = (name, status, conclusion = null, startedAt = '2026-12-02T10:01:00Z') => ({
  name,
  status,
  conclusion,
  started_at: startedAt,
});
/** @param {number} n @param {string} status @param {string | null} [conclusion] */
const check = (n, status, conclusion) =>
  job(`environment-checks / staging-checks (mobile ${n}/4)`, status, conclusion);
/** @param {number} n */
const before = (n, conclusion = 'success') =>
  job(
    `environment-checks / staging-checks (mobile ${n}/4)`,
    'completed',
    conclusion,
    '2026-12-02T09:30:00Z',
  );
/** @param {string} status @param {string | null} [conclusion] @param {string} [startedAt] */
const gate = (status, conclusion, startedAt) =>
  job('environment-checks / preview-ready', status, conclusion, startedAt);
/** @param {number} seconds */
const ownJob = (seconds) =>
  job('environment-checks / preview', 'in_progress', null, new Date(seconds * 1000).toISOString());
/** @param {ReturnType<typeof job>[]} list */
const listed = (...list) =>
  JSON.stringify({ jobs: [job('check', 'completed', 'success'), ...list] });

/**
 * @param {(string | null)[]} answers
 * @param {Record<string, string>} [env]
 */
async function hold(answers, env = {}) {
  /** @type {string[]} */
  const asked = [];
  /** @type {string[]} */
  const out = [];
  /** @type {Record<string, string>} */
  const outputs = {};
  let clock = Number(env.CLOCK ?? 1000);
  let polls = 0;
  const code = await main(
    [],
    { GITHUB_REPOSITORY: 'o/r', RUN_ID: '7', RUN_ATTEMPT: '2', ...env },
    {
      gh: (path) => {
        asked.push(path);
        if (!path.includes('/jobs')) return JSON.stringify({ run_started_at: SINCE });
        return answers[Math.min(polls++, answers.length - 1)] ?? null;
      },
      now: () => clock,
      sleep: async (seconds) => {
        clock += seconds;
      },
      out: (line) => out.push(line),
      output: (name, value) => {
        outputs[name] = value;
      },
    },
  );
  return { code, out: out.join('\n'), asked, polls, outputs };
}

describe('preview-hold', () => {
  it('waits for the gate, then for every check of this run attempt, and returns when all passed', async () => {
    const held = await hold([
      listed(gate('in_progress')),
      listed(gate('completed', 'success')),
      listed(gate('completed', 'success'), check(1, 'queued'), check(2, 'queued')),
      listed(
        gate('completed', 'success'),
        check(1, 'completed', 'success'),
        check(2, 'in_progress'),
      ),
      listed(
        gate('completed', 'success'),
        check(1, 'completed', 'success'),
        check(2, 'completed', 'success'),
      ),
    ]);
    assert.equal(held.code, 0, held.out);
    assert.match(held.out, /the 2 checks of this attempt have finished after 60 s/);
    assert.equal(held.polls, 5);
    assert.equal(held.asked[0], 'repos/o/r/actions/runs/7/attempts/2');
    assert.equal(held.asked[1], 'repos/o/r/actions/runs/7/attempts/2/jobs?per_page=100');
  });

  it('fails with a check that failed, so that re-running the failed jobs builds the preview again', async () => {
    const held = await hold([
      listed(
        gate('completed', 'success'),
        check(1, 'completed', 'success'),
        check(2, 'completed', 'failure'),
      ),
    ]);
    assert.equal(held.code, 3);
    assert.match(held.out, /1 of the 2 checks did not pass/);
    assert.match(held.out, /Re-run failed jobs/);
  });

  it('after a re-run of the failed jobs, does not take the checks of the attempt before for its own', async () => {
    const earlierGate = gate('completed', 'success', '2026-12-02T09:20:00Z');
    const held = await hold([
      listed(earlierGate, before(1), before(2), before(3, 'failure'), check(4, 'queued')),
      listed(earlierGate, before(1), before(2), before(3, 'failure'), check(4, 'in_progress')),
      listed(
        earlierGate,
        before(1),
        before(2),
        before(3, 'failure'),
        check(4, 'completed', 'success'),
      ),
    ]);
    assert.equal(held.code, 0, held.out);
    assert.equal(held.polls, 3);
    assert.match(held.out, /the 1 checks of this attempt have finished/);
  });

  it('releases at once when this attempt only built the preview again, and when the gate failed', async () => {
    const alone = await hold([
      listed(gate('completed', 'success', '2026-12-02T09:20:00Z'), before(1), before(2)),
    ]);
    assert.equal(alone.code, 0, alone.out);
    assert.equal(alone.polls, 1);
    const skipped = job(
      'environment-checks / staging-checks (${{ matrix.check }})',
      'completed',
      'skipped',
    );
    const failedGate = await hold([
      listed(gate('in_progress')),
      listed(gate('completed', 'failure'), skipped),
    ]);
    assert.equal(failedGate.code, 3);
    assert.equal(failedGate.polls, 2);
  });

  it('keeps the preview while perf finished and GitHub has not listed the shards that need it yet', async () => {
    const done = gate('completed', 'success');
    /** @param {string} status @param {string | null} [conclusion] */
    const perf = (status, conclusion) =>
      job('environment-checks / staging-checks (perf 2/2)', status, conclusion);
    /** @param {string} status @param {string | null} [conclusion] */
    const desktop = (status, conclusion) =>
      job('environment-checks / staging-checks (perf 1/2)', status, conclusion);
    const first = desktop('completed', 'success');
    const held = await hold([
      listed(done, desktop('in_progress')),
      listed(done, first),
      listed(done, first, perf('in_progress')),
      listed(done, first, perf('completed', 'success')),
      listed(done, first, perf('completed', 'success'), check(1, 'queued'), check(2, 'queued')),
      listed(
        done,
        first,
        perf('completed', 'success'),
        check(1, 'completed', 'success'),
        check(2, 'completed', 'success'),
      ),
    ]);
    assert.equal(held.code, 0, held.out);
    assert.equal(held.polls, 6);
    assert.match(held.out, /the 4 checks of this attempt have finished/);

    const failed = await hold([
      listed(done, perf('completed', 'failure')),
      listed(done, perf('completed', 'failure'), check(1, 'in_progress')),
      listed(done, perf('completed', 'failure'), check(1, 'completed', 'success')),
    ]);
    assert.equal(failed.code, 3, failed.out);
    assert.equal(failed.polls, 3);
    assert.match(failed.out, /1 of the 2 checks did not pass/);

    const cancelled = await hold([listed(done, perf('completed', 'cancelled'))]);
    assert.equal(cancelled.code, 3, cancelled.out);
    assert.equal(cancelled.polls, 1);

    const never = await hold([listed(done, perf('completed', 'success'))], {
      PREVIEW_HOLD_SECONDS: '60',
    });
    assert.equal(never.code, 1, never.out);
    assert.match(
      never.out,
      /The hold timed out after 60 s: perf's 1 shards had finished and GitHub listed none of the checks that follow them/,
    );
    assert.deepEqual(never.outputs, { 'timed-out': 'true', seconds: '60', open: '' });
  });

  it('on a pull request, where both perf shards run at once, waits for the slower one and then for the checks', async () => {
    const done = gate('completed', 'success');
    /** @param {number} n @param {string} status @param {string | null} [conclusion] */
    const perf = (n, status, conclusion) =>
      job(`environment-checks / staging-checks (perf ${n}/2)`, status, conclusion);
    const both = [perf(1, 'completed', 'success'), perf(2, 'completed', 'success')];
    const held = await hold([
      listed(done, perf(1, 'in_progress'), perf(2, 'in_progress')),
      listed(done, perf(1, 'in_progress'), perf(2, 'completed', 'success')),
      listed(done, perf(1, 'in_progress'), perf(2, 'completed', 'failure')),
      listed(done, ...both),
      listed(done, ...both, check(1, 'in_progress')),
      listed(done, ...both, check(1, 'completed', 'success')),
    ]);
    assert.equal(held.code, 0, held.out);
    assert.equal(held.polls, 6);
    assert.match(held.out, /the 3 checks of this attempt have finished/);
  });

  it('keeps holding while the jobs cannot be listed', async () => {
    const held = await hold([
      'not json',
      null,
      JSON.stringify({ jobs: [{ name: 1 }] }),
      listed(gate('completed', 'success'), check(1, 'completed', 'success')),
    ]);
    assert.equal(held.code, 0, held.out);
    assert.equal(held.polls, 4);
  });

  it('asks again for the start of the attempt until it has one', async () => {
    /** @type {string[]} */
    const asked = [];
    let starts = 0;
    let clock = 0;
    const code = await main(
      [],
      { GITHUB_REPOSITORY: 'o/r', RUN_ID: '7', RUN_ATTEMPT: '2' },
      {
        gh: (path) => {
          asked.push(path);
          if (path.includes('/jobs'))
            return listed(gate('completed', 'success'), check(1, 'completed', 'success'));
          return starts++ === 0 ? null : JSON.stringify({ run_started_at: SINCE });
        },
        now: () => clock,
        sleep: async (seconds) => {
          clock += seconds;
        },
        out: () => {},
        output: () => {},
      },
    );
    assert.equal(code, 0);
    assert.deepEqual(
      asked.map((path) => path.endsWith('/jobs?per_page=100')),
      [false, false, true],
    );
  });

  it('gives up at its limit and says to make the checks faster, never the limit longer', async () => {
    const held = await hold(
      [
        listed(
          gate('completed', 'success'),
          check(1, 'in_progress'),
          check(2, 'completed', 'success'),
        ),
      ],
      { PREVIEW_HOLD_SECONDS: '60' },
    );
    assert.equal(held.code, 1);
    assert.equal(held.polls, 5);
    assert.match(
      held.out,
      /^::error::The hold timed out after 60 s: 1 of 2 checks were still open: staging-checks \(mobile 1\/4\)\. The preview is destroyed at this limit/m,
    );
    assert.match(held.out, /split it into more shards/);
    assert.doesNotMatch(held.out, /have finished|did not pass/);
    assert.deepEqual(held.outputs, {
      'timed-out': 'true',
      seconds: '60',
      open: 'staging-checks (mobile 1/4)',
    });
  });

  it('holds until the time of its own job ends, not a fixed time after it started, so the wait for perf costs the checks nothing', async () => {
    const open = listed(ownJob(1000), gate('completed', 'success'), check(1, 'in_progress'));
    const held = await hold([open], { CLOCK: '1140' });
    assert.equal(held.code, 1);
    assert.equal(1000 + JOB_SECONDS - AFTER_HOLD_SECONDS, 4480);
    assert.match(
      held.out,
      /^::error::The hold timed out after 3345 s, where its job's 3480 s end: 1 of 1 checks/m,
    );
    assert.equal(held.outputs.seconds, '3345');
    const late = Array.from({ length: 95 }, () => open);
    late.push(listed(ownJob(1000), gate('completed', 'success'), check(1, 'completed', 'success')));
    const passed = await hold(late, { CLOCK: '1140' });
    assert.equal(passed.code, 0);
    assert.match(passed.out, /have finished after 1425 s/);
  });

  it('holds less after a slow build, so the job still has its time to take the preview down', async () => {
    const held = await hold(
      [listed(ownJob(1000), gate('completed', 'success'), check(1, 'in_progress'))],
      { CLOCK: '1600' },
    );
    assert.match(held.out, /timed out after 2880 s, where its job's 3480 s end/);
  });

  it('counts with the timeout the workflow gives its job preview', () => {
    const workflow = readFileSync(
      fileURLToPath(new URL('../../.github/workflows/environment-checks.yml', import.meta.url)),
      'utf8',
    );
    const preview = jobs(workflow).find(({ name }) => name === 'preview');
    assert.equal(Number(preview?.timeout) * 60, JOB_SECONDS);
    const listing = JSON.parse(
      listed(ownJob(1000), job('environment-checks / preview-ready', 'in_progress')),
    );
    assert.equal(stateOf(listing, SINCE).jobStarted, 1000);
    assert.equal(stateOf(JSON.parse(listed(gate('in_progress'))), SINCE).jobStarted, null);
  });

  it('writes no output when the checks finish, passed or not', async () => {
    const passed = await hold([
      listed(gate('completed', 'success'), check(1, 'completed', 'success')),
    ]);
    const failed = await hold([
      listed(gate('completed', 'success'), check(1, 'completed', 'failure')),
    ]);
    assert.deepEqual(passed.outputs, {});
    assert.deepEqual(failed.outputs, {});
  });

  it('says what it was still waiting for when it times out', async () => {
    const waiting = await hold([listed(gate('in_progress'))], { PREVIEW_HOLD_SECONDS: '30' });
    assert.match(waiting.out, /timed out after 30 s: the job preview-ready had not finished/);
    const unread = await hold([null], { PREVIEW_HOLD_SECONDS: '30' });
    assert.match(unread.out, /timed out after 30 s: the jobs of this attempt could not be listed/);
    assert.equal(unread.outputs['timed-out'], 'true');
    assert.equal(
      waitingFor({ ...UNKNOWN, listed: true, gateOpen: 0 }),
      'no check of this attempt was listed',
    );
    const two = stateOf(
      JSON.parse(listed(gate('completed', 'success'), check(1, 'queued'), check(2, 'in_progress'))),
      SINCE,
    );
    assert.equal(
      waitingFor(two),
      '2 of 2 checks were still open: staging-checks (mobile 1/4) (no runner yet), staging-checks (mobile 2/4)',
    );
  });

  it('counts nothing as finished while it cannot tell', () => {
    assert.equal(finished(UNKNOWN), false);
    assert.deepEqual(stateOf({ jobs: 'x' }, SINCE), UNKNOWN);
    assert.deepEqual(stateOf(null, SINCE), UNKNOWN);
  });

  it('leaves a check that never got a runner to fail as not run, instead of timing out for it, and fails so that a re-run builds the preview again', async () => {
    const queued = listed(
      ownJob(1000),
      gate('completed', 'success'),
      check(1, 'completed', 'success'),
      check(2, 'queued'),
    );
    const held = await hold([queued], { CLOCK: '1140' });
    assert.equal(held.code, 3, held.out);
    assert.match(
      held.out,
      /^::error::The preview's time is up after 3345 s with 1 of 2 checks still waiting for a runner: staging-checks \(mobile 2\/4\) \(no runner yet\)\. Each finds the preview gone when it starts and fails as not run/m,
    );
    assert.doesNotMatch(held.out, /timed out/);
    assert.deepEqual(held.outputs, {});
    const failed = await hold(
      [
        listed(
          ownJob(1000),
          gate('completed', 'success'),
          check(1, 'completed', 'failure'),
          check(2, 'queued'),
        ),
      ],
      { CLOCK: '1140' },
    );
    assert.equal(failed.code, 3);
    const running = stateOf(
      JSON.parse(listed(gate('completed', 'success'), check(1, 'in_progress'), check(2, 'queued'))),
      SINCE,
    );
    assert.equal(queuedOnly(running), false);
    assert.equal(queuedOnly(UNKNOWN), false);
  });

  it('is started by its launcher, which keeps the path the workflow names', () => {
    const here = path.dirname(fileURLToPath(import.meta.url));
    const ran = spawnSync('bash', [path.join(here, 'preview-hold.sh'), '--help'], {
      encoding: 'utf8',
    });
    assert.equal(ran.status, 0);
    assert.match(ran.stdout, /^preview-hold\.sh\n/);
  });
});

const T0 = Date.parse(SINCE) / 1000;
/** @param {number} minutes */
const at = (minutes) => T0 + minutes * 60;

/**
 * @param {string[]} args
 * @param {(string | null)} jobs
 * @param {number} clock
 */
async function fit(args, jobs, clock) {
  /** @type {string[]} */
  const out = [];
  /** @type {Record<string, string>} */
  const outputs = {};
  const code = await main(
    args,
    { GITHUB_REPOSITORY: 'o/r', RUN_ID: '7', RUN_ATTEMPT: '1' },
    {
      gh: (path) => (path.includes('/jobs') ? jobs : JSON.stringify({ run_started_at: SINCE })),
      now: () => clock,
      sleep: async () => {},
      out: (line) => out.push(line),
      output: (name, value) => {
        outputs[name] = value;
      },
    },
  );
  return { code, out: out.join('\n'), outputs };
}

describe('preview-hold --fits, for a check that waited for its runner', () => {
  const preview = listed(ownJob(at(5)), gate('completed', 'success'));

  it('runs a check that fits in what is left of the preview’s job', async () => {
    const early = await fit(['--fits', '487'], preview, at(6));
    assert.equal(early.code, 0);
    assert.match(early.out, /the preview has 3420 s left and the check needs about 731 s: it runs/);
    assert.deepEqual(early.outputs, {});
    const short = await fit(['--fits', '35'], preview, at(60));
    assert.match(short.out, /the preview has 180 s left and the check needs about 53 s: it runs/);
  });

  it('runs the checks of the red run 53190005172, which got their runners after 25 min of queue', async () => {
    const start = at(5);
    const mobile = await fit(['--fits', '487'], preview, start + 1285);
    assert.deepEqual(mobile.outputs, {});
    assert.match(
      mobile.out,
      /the preview has 2195 s left and the check needs about 731 s: it runs/,
    );
    const mcp = await fit(['--fits', '35'], preview, start + 1669);
    assert.match(mcp.out, /the preview has 1811 s left and the check needs about 53 s: it runs/);
  });

  it('does not run a check that got its runner too late even for the longer job, and says it was no failure of the code', async () => {
    const late = await fit(['--fits', '487'], preview, at(60));
    assert.equal(late.code, 0);
    assert.deepEqual(late.outputs, { fits: 'false', waited: '3600' });
    assert.match(
      late.out,
      /^Not run: this check got its runner 3600 s after the run attempt started, and the preview had 180 s left, less than the 731 s it needs \(487 s measured, times 1\.5\)\. Nothing of the code was found wrong/m,
    );
    const ended = listed(
      job(
        'environment-checks / preview',
        'completed',
        'success',
        new Date(at(5) * 1000).toISOString(),
      ),
      gate('completed', 'success'),
    );
    const gone = await fit(['--fits', '35'], ended, at(50));
    assert.equal(gone.outputs.fits, 'false');
    assert.match(gone.out, /the preview was already taken down, less than the 53 s it needs/);
  });

  it('runs the check when it cannot tell what is left, and asks for the seconds', async () => {
    const unread = await fit(['--fits', '100'], null, at(60));
    assert.equal(unread.code, 0);
    assert.deepEqual(unread.outputs, {});
    assert.match(unread.out, /could not be told: the check runs/);
    assert.equal((await fit(['--fits'], preview, at(6))).code, 2);
    assert.equal(FIT_FACTOR, 1.5);
  });

  it('counts only this attempt’s preview: after a re-run the one before has ended but is not the preview', () => {
    const before = JSON.parse(
      listed(job('environment-checks / preview', 'completed', 'success', '2026-12-02T09:30:00Z')),
    );
    const budget = JOB_SECONDS - AFTER_HOLD_SECONDS;
    assert.equal(previewLeft(before, SINCE, at(60), budget), null);
    assert.equal(previewLeft(JSON.parse(preview), SINCE, at(60), budget), 180);
    assert.equal(previewLeft(JSON.parse(preview), SINCE, at(70), budget), 0);
  });

  it('is what each check of the preview runs before it starts, with the seconds the matrix gives it', () => {
    const root = new URL('../../', import.meta.url);
    const workflow = readFileSync(
      fileURLToPath(new URL('.github/workflows/environment-checks.yml', root)),
      'utf8',
    );
    const decide = readFileSync(
      fileURLToPath(new URL('.claude/skills/my-home-environments/src/ci/decide.ts', root)),
      'utf8',
    );
    const step = /NOT_RUN_STEP = '([^']+)'/.exec(decide)?.[1] ?? '';
    assert.ok(step.length > 0);
    assert.ok(workflow.includes(`- name: ${step}\n        if: steps.fits.outputs.fits == 'false'`));
    assert.match(
      workflow,
      /CHECK_SECONDS: \$\{\{ matrix\.seconds \}\}\n\s+run: tools\/ci\/preview-hold\.sh --fits "\$CHECK_SECONDS"/,
    );
    assert.match(
      workflow,
      /if: steps\.token\.outputs\.present == 'true' && steps\.fits\.outputs\.fits != 'false'/,
    );
  });
});
