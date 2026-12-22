// @ts-check
import { spawnSync } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

export const USAGE = `preview-hold.sh

Keeps the job that owns a pull request's preview alive while the checks of the same run attempt use it, and
returns as soon as the last one has finished, so the cluster and its tunnel are destroyed right away. The checks
are the jobs whose name starts with "staging-checks (", and only those that ran in this attempt: after "Re-run
failed jobs" GitHub lists the jobs it did not run again too, as finished, with the times of the attempt before,
so a job counts when it started after this attempt did or has not finished. The hold also waits for the job
"preview-ready" of this attempt: the checks exist only once it has finished. The shards need the shards of
"staging-checks (perf I/N)" as well, and GitHub lists them only after those finished, whether they passed or
failed: while perf's shards are the only checks and finished, none cancelled nor skipped, the hold waits for them.
Environment: GITHUB_REPOSITORY, RUN_ID, RUN_ATTEMPT, GH_TOKEN (actions: read); PREVIEW_HOLD_SECONDS (1320: what
a 30-minute job has left after it built the cluster) and PREVIEW_HOLD_SLEEP (15).
Exit 0 when every check of this attempt passed (or none ran: this attempt only built the preview again).
Exit 3 when one failed, was cancelled or was skipped: the job then fails too, so that "Re-run failed jobs"
runs it again with the checks and they find a preview. Exit 1 when the checks did not finish in time: a check
suite that does not fit is made faster or split into shards, never given a longer limit.`;

/**
 * @typedef {{ name: string, status: string, conclusion: string | null, started_at: string | null }} Job
 * @typedef {{ gateOpen: number, gateRan: number, all: number, open: number, bad: number, shardsDue: boolean }} State
 */

/** @type {State} */
export const UNKNOWN = { gateOpen: 1, gateRan: 1, all: 0, open: 0, bad: 0, shardsDue: false };

export const PERF = 'staging-checks (perf ';

/** @param {unknown} value */
const isJob = (value) =>
  typeof value === 'object' &&
  value !== null &&
  typeof (/** @type {Job} */ (value).name) === 'string' &&
  typeof (/** @type {Job} */ (value).status) === 'string';

/**
 * @param {unknown} listing
 * @param {string} since
 * @returns {State}
 */
export function stateOf(listing, since) {
  const jobs = /** @type {{ jobs?: unknown }} */ (listing ?? {}).jobs;
  if (!Array.isArray(jobs) || !jobs.every(isJob)) return UNKNOWN;
  const mine = /** @type {Job[]} */ (jobs)
    .filter((job) => job.status !== 'completed' || (job.started_at ?? '') >= since)
    .map((job) => ({ ...job, name: job.name.split(' / ').at(-1) ?? job.name }));
  const checks = mine.filter((job) => job.name.startsWith('staging-checks ('));
  const gates = mine.filter((job) => job.name === 'preview-ready');
  return {
    gateOpen: gates.filter((job) => job.status !== 'completed').length,
    gateRan: gates.length,
    all: checks.length,
    open: checks.filter((job) => job.status !== 'completed').length,
    bad: checks.filter((job) => job.status === 'completed' && job.conclusion !== 'success').length,
    shardsDue:
      checks.length > 0 &&
      checks.every(
        (job) =>
          job.name.startsWith(PERF) &&
          job.status === 'completed' &&
          job.conclusion !== 'cancelled' &&
          job.conclusion !== 'skipped',
      ),
  };
}

/** @param {State} state */
export const finished = (state) =>
  state.gateOpen === 0 &&
  state.open === 0 &&
  !state.shardsDue &&
  (state.all > 0 || state.gateRan === 0);

/**
 * @typedef {{
 *   gh: (path: string) => string | null,
 *   now: () => number,
 *   sleep: (seconds: number) => Promise<void>,
 *   out: (line: string) => void,
 * }} Deps
 */

/** @param {string | null} text */
const parsed = (text) => {
  if (text === null) return null;
  try {
    return /** @type {unknown} */ (JSON.parse(text));
  } catch {
    return null;
  }
};

/**
 * @param {readonly string[]} args
 * @param {Record<string, string | undefined>} env
 * @param {Deps} deps
 */
export async function main(args, env, deps) {
  if (args[0] === '--help') {
    deps.out(USAGE);
    return 0;
  }
  const limit = Number(env.PREVIEW_HOLD_SECONDS || 1320);
  const pause = Number(env.PREVIEW_HOLD_SLEEP || 15);
  const started = deps.now();
  const run = `repos/${env.GITHUB_REPOSITORY}/actions/runs/${env.RUN_ID}/attempts/${env.RUN_ATTEMPT}`;
  let since = '';
  for (;;) {
    if (!since) {
      const attempt = /** @type {{ run_started_at?: unknown } | null} */ (parsed(deps.gh(run)));
      since = typeof attempt?.run_started_at === 'string' ? attempt.run_started_at : '';
    }
    const state = /^[0-9TZ:-]+$/.test(since)
      ? stateOf(parsed(deps.gh(`${run}/jobs?per_page=100`)), since)
      : UNKNOWN;
    if (finished(state)) {
      deps.out(
        `the ${state.all} checks of this attempt have finished after ${deps.now() - started} s: the preview can go`,
      );
      if (state.bad > 0) {
        deps.out(
          `::error::${state.bad} of the ${state.all} checks did not pass: the last step of this job names them and prints their FAIL lines. This job fails with them so that "Re-run failed jobs" builds the preview again for them.`,
        );
        return 3;
      }
      return 0;
    }
    if (deps.now() - started >= limit) {
      deps.out(
        `::error::${state.open} of ${state.all} checks were still running after ${limit} s: the preview is destroyed at its limit. Make the slowest check faster or split it into more shards (docs/deployment.md § Shards).`,
      );
      return 1;
    }
    await deps.sleep(pause);
  }
}

/** @returns {Deps} */
export const realDeps = () => ({
  gh: (path) => {
    const ran = spawnSync('gh', ['api', path], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    return ran.status === 0 ? ran.stdout : null;
  },
  now: () => Math.floor(Date.now() / 1000),
  sleep: (seconds) => sleep(seconds * 1000),
  out: (line) => console.log(line),
});

if (process.argv[1] === fileURLToPath(import.meta.url))
  process.exitCode = await main(process.argv.slice(2), process.env, realDeps());
