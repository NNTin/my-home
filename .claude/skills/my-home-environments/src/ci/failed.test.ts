import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { type CiDeps, failedChecks, stagingChecksResult } from '../commands/ci';
import { EXIT, execute } from '../exit';
import { captureIo, fakeFetch, fakeGh } from '../testing';
import type { Shard } from './decide';
import {
  explanation,
  failLines,
  holdOf,
  holdTimedOut,
  LINE_LENGTH,
  LINES_PER_CHECK,
  notPassed,
} from './failed';

const ESC = String.fromCharCode(27);
const TOKEN = 'ghs_abcdefghijklmnopqrstuvwxyz0123456789';
const stamp = (n: number) => `2026-12-22T01:27:${String(n).padStart(2, '0')}.6146067Z `;

const FAILED_SHARD_LOG = [
  '\uFEFF2026-12-22T01:18:29.7991858Z Current runner version: 2.338.2',
  '##[group]Run "$SCRIPTS/staging-checks.sh" "$CHECK" "$REVISION" --out staging-checks --shard 2/3',
  'ok    on a desktop: ?view=eye opens eye level in a room and settles',
  `FAIL  on a desktop: opening ?view=eye never blocks the main thread for 15 s: 19 long tasks, longest 15907 ms`,
  `${ESC}[31mFAIL${ESC}[0m  on a phone: the token ${TOKEN} must never show`,
  'FAIL  on a phone: the photo data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD never shows',
  `FAIL  on a phone: a run ${'Qk'.repeat(80)} is cut`,
  'page CPU opening ?view=eye on a desktop: 3166 ms texSubImage2D',
  'ok    no console, page or request errors in the browser',
  'FAILED: on a desktop: opening ?view=eye never blocks the main thread for 15 s',
  'time  mobile/2/3 493.1 s',
  '##[error]Process completed with exit code 1.',
  'Post job cleanup.',
  'Cleaning up orphan processes',
]
  .map((line, n) => (n === 0 ? line : `${stamp(n)}${line}`))
  .join('\n');

const shard = (id: number, name: string, conclusion: string | null): Shard => ({
  id,
  name,
  conclusion,
  url: `https://github.com/o/r/actions/runs/42/job/${id}`,
});

describe('failLines: what a failed shard said, from its log', () => {
  it('keeps its FAIL and FAILED lines, without the time stamps, the colours or the cleanup', () => {
    const { lines, more } = failLines(FAILED_SHARD_LOG, []);
    expect(more).toBe(0);
    expect(lines[0]).toBe(
      'FAIL  on a desktop: opening ?view=eye never blocks the main thread for 15 s: 19 long tasks, longest 15907 ms',
    );
    expect(lines.at(-1)).toBe(
      'FAILED: on a desktop: opening ?view=eye never blocks the main thread for 15 s',
    );
    expect(lines).toHaveLength(5);
    expect(lines.join('\n')).not.toMatch(/ok |Process completed|cleanup|page CPU|2026-12-22T/);
  });

  it('never prints a token or photo data', () => {
    const text = failLines(FAILED_SHARD_LOG, [TOKEN]).lines.join('\n');
    expect(text).not.toContain(TOKEN);
    expect(text).not.toContain('/9j/4AAQ');
    expect(text).not.toContain('QkQkQkQk');
    expect(text).toContain('the token [redacted-github-token] must never show');
    expect(text).toContain('the photo [data] never shows');
    expect(text).toContain('a run [long run] is cut');
  });

  it('keeps the errors and what staging-checks.sh reported, clips long lines and counts what it leaves out', () => {
    const log = [
      `${stamp(1)}##[error]https://home-pr-1.nntin.xyz did not answer as abc within 900 s`,
      `${stamp(2)}staging-checks.sh: the preview ran another commit after the check: run it again`,
      `${stamp(3)}FAIL  ${'x '.repeat(LINE_LENGTH)}`,
      ...Array.from({ length: LINES_PER_CHECK + 2 }, (_, n) => `${stamp(4)}FAIL  part ${n}`),
    ].join('\r\n');
    const { lines, more } = failLines(log, []);
    expect(lines[0]).toBe('error: https://home-pr-1.nntin.xyz did not answer as abc within 900 s');
    expect(lines[1]).toBe(
      'staging-checks.sh: the preview ran another commit after the check: run it again',
    );
    expect(lines[2]).toHaveLength(LINE_LENGTH + 1);
    expect(lines).toHaveLength(LINES_PER_CHECK);
    expect(more).toBe(5);
  });
});

describe('explanation: the summary section and the last lines of the log', () => {
  it('names each check that did not pass, its job and its lines', () => {
    const failed = notPassed([
      shard(1, 'staging-checks (walk)', 'success'),
      shard(2, 'staging-checks (mobile 2/3)', 'failure'),
      shard(3, 'staging-checks (catalog 1/2)', 'skipped'),
      shard(4, 'staging-checks (perf 1/2)', 'cancelled'),
      shard(5, 'staging-checks (light)', null),
    ]);
    expect(failed.map((s) => s.name)).toEqual([
      'staging-checks (mobile 2/3)',
      'staging-checks (perf 1/2)',
    ]);
    const [mobile, perf] = failed as [Shard, Shard];
    const told = explanation(
      [
        { shard: mobile, log: { ok: true, text: FAILED_SHARD_LOG } },
        { shard: perf, log: { ok: false, why: 'HTTP 404' } },
      ],
      2,
      [],
    );
    expect(told.summary).toContain(
      '**staging-checks (mobile 2/3)**: failure ([its job](https://github.com/o/r/actions/runs/42/job/2))',
    );
    expect(told.summary).toContain('```text\nFAIL  on a desktop: opening ?view=eye');
    expect(told.summary).toContain('its log could not be read (HTTP 404)');
    expect(told.summary).toContain('… and 2 more: see the table.');
    const lines = told.log.trimEnd().split('\n');
    expect(lines).toContain(
      'staging-checks (mobile 2/3): failure, https://github.com/o/r/actions/runs/42/job/2',
    );
    expect(lines).toContain(
      '  FAILED: on a desktop: opening ?view=eye never blocks the main thread for 15 s',
    );
    expect(lines.at(-1)).toBe('… and 2 more');
  });

  it('says so when a log has no FAIL line', () => {
    const told = explanation(
      [
        {
          shard: shard(1, 'staging-checks (walk)', 'failure'),
          log: { ok: true, text: 'ok    a\n' },
        },
      ],
      0,
      [],
    );
    expect(told.log).toContain('  no FAIL line in its log: read the job');
  });
});

describe('the commands read the failed shards’ logs and print their FAIL lines last', () => {
  const jobs = {
    jobs: [
      {
        id: 7,
        name: 'environment-checks / staging-checks (walk)',
        conclusion: 'success',
        html_url: 'u7',
      },
      {
        id: 8,
        name: 'environment-checks / staging-checks (mobile 2/3)',
        conclusion: 'failure',
        html_url: 'https://github.com/o/r/actions/runs/42/job/8',
      },
      { id: 9, name: 'environment-checks / preview', conclusion: null, html_url: 'u9' },
    ],
  };

  function deps(env: Record<string, string>, logStatus = 200) {
    const dir = mkdtempSync(path.join(tmpdir(), 'failed-'));
    const summary = path.join(dir, 'summary');
    const fetched = fakeFetch((url) =>
      url === 'https://api.github.com/repos/o/r/actions/jobs/8/logs'
        ? { status: logStatus, body: FAILED_SHARD_LOG }
        : { status: 404 },
    );
    const slept: number[] = [];
    const ci: CiDeps = {
      env: {
        GITHUB_STEP_SUMMARY: summary,
        GITHUB_REPOSITORY: 'o/r',
        RUN_ID: '42',
        GH_TOKEN: TOKEN,
        ...env,
      },
      gh: fakeGh(() => jobs).gh,
      fetch: fetched.fetch,
      sleep: async (ms) => {
        slept.push(ms);
      },
      stdin: async () => '',
    };
    return { ci, fetched, slept, summary: () => readFileSync(summary, 'utf8') };
  }

  it('staging-checks-result.sh ends its summary and its log with what the failed shard said', async () => {
    const d = deps({
      CHANNEL: 'staging',
      PUBLISH: 'success',
      DEPLOY: 'success',
      CHECKS: 'failure',
      TOKEN_SET: 'true',
    });
    const io = captureIo();
    expect(
      await execute(
        stagingChecksResult(() => d.ci),
        [],
        io,
      ),
    ).toBe(EXIT.error);
    expect(d.fetched.calls).toEqual([
      {
        url: 'https://api.github.com/repos/o/r/actions/jobs/8/logs',
        auth: `Bearer ${TOKEN}`,
        method: 'GET',
      },
    ]);
    expect(d.summary()).toMatch(/^### Browser checks on staging: FAILED/);
    expect(d.summary()).toContain('**staging-checks (mobile 2/3)**: failure');
    expect(d.summary()).toContain('FAIL  on a desktop: opening ?view=eye');
    const lines = io.output().trimEnd().split('\n');
    expect(lines[0]).toBe('::error::browser checks on staging: FAILED');
    expect(lines.at(-1)).toBe(
      '  FAILED: on a desktop: opening ?view=eye never blocks the main thread for 15 s',
    );
    expect(io.output()).not.toContain(TOKEN);
  });

  it('failed-checks.sh does the same for the preview job, and retries a log not there yet', async () => {
    const d = deps({}, 404);
    const io = captureIo();
    expect(
      await execute(
        failedChecks(() => d.ci),
        [],
        io,
      ),
    ).toBe(EXIT.ok);
    expect(d.fetched.calls).toHaveLength(3);
    expect(d.slept).toEqual([5000, 5000]);
    expect(io.output()).toContain('staging-checks (mobile 2/3): failure');
    expect(io.output().trimEnd().split('\n').at(-1)).toBe('  its log could not be read (HTTP 404)');

    const read = deps({});
    const out = captureIo();
    expect(
      await execute(
        failedChecks(() => read.ci),
        [],
        out,
      ),
    ).toBe(EXIT.ok);
    expect(read.summary()).toContain('#### The checks that did not pass, and what they said');
    expect(out.output().trimEnd().split('\n').at(-1)).toBe(
      '  FAILED: on a desktop: opening ?view=eye never blocks the main thread for 15 s',
    );
  });

  it('failed-checks.sh says when nothing failed, and fails when the jobs cannot be listed', async () => {
    const d = deps({});
    d.ci = { ...d.ci, gh: fakeGh(() => ({ jobs: [jobs.jobs[0]] })).gh };
    const io = captureIo();
    expect(
      await execute(
        failedChecks(() => d.ci),
        [],
        io,
      ),
    ).toBe(EXIT.ok);
    expect(io.output()).toContain('passed or was skipped');
    expect(d.fetched.calls).toEqual([]);

    const unlisted = { ...d.ci, gh: fakeGh(() => new Error('gh failed')).gh };
    const err = captureIo();
    expect(
      await execute(
        failedChecks(() => unlisted),
        [],
        err,
      ),
    ).toBe(EXIT.error);
    expect(err.output()).toContain('could not be listed');
  });

  it('failed-checks.sh says plainly that the hold timed out and names the open checks, never that all passed', async () => {
    const held = {
      HOLD_TIMED_OUT: 'true',
      HOLD_SECONDS: '1320',
      HOLD_OPEN: 'staging-checks (light), staging-checks (mobile 3/3)',
    };
    const d = deps(held);
    d.ci = { ...d.ci, gh: fakeGh(() => ({ jobs: [jobs.jobs[0]] })).gh };
    const io = captureIo();
    expect(
      await execute(
        failedChecks(() => d.ci),
        [],
        io,
      ),
    ).toBe(EXIT.ok);
    expect(io.output()).not.toContain('passed or was skipped');
    expect(io.output()).toContain(
      "The preview's hold timed out after 1320 s: this job failed because the checks did not finish in time",
    );
    expect(io.output()).toContain(
      'Still open then: staging-checks (light), staging-checks (mobile 3/3).',
    );
    expect(io.output().trimEnd().split('\n').at(-1)).toBe(
      'No staging-checks job had failed by then: the timeout is the only failure so far.',
    );
    expect(d.summary()).toContain("#### The preview's hold timed out");
    expect(d.summary()).toContain('Still open then: staging-checks (light)');

    const both = deps(held);
    const out = captureIo();
    expect(
      await execute(
        failedChecks(() => both.ci),
        [],
        out,
      ),
    ).toBe(EXIT.ok);
    const text = out.output();
    expect(text).toContain('1 staging-checks job(s) had not passed by then, below.');
    expect(text.indexOf("The preview's hold timed out")).toBeLessThan(
      text.indexOf('The checks that did not pass, and what they said:'),
    );
    expect(text).toContain('staging-checks (mobile 2/3): failure');
  });

  it('reads the hold from the environment of the step, and only a timeout', () => {
    expect(holdOf({})).toBeNull();
    expect(holdOf({ HOLD_TIMED_OUT: '', HOLD_OPEN: 'staging-checks (light)' })).toBeNull();
    expect(holdOf({ HOLD_TIMED_OUT: 'true' })).toEqual({ seconds: '', open: [] });
    const unnamed = holdTimedOut({ seconds: '', open: [] }, 0, []);
    expect(unnamed.log).toContain("The preview's hold timed out: this job failed");
    expect(unnamed.log).toContain('It named no check as still open');
    const secret = holdTimedOut({ seconds: '60', open: [`staging-checks (${TOKEN})`] }, 2, [TOKEN]);
    expect(secret.log).not.toContain(TOKEN);
    expect(secret.summary).toContain('2 staging-checks job(s) had not passed by then, below.');
  });
});
