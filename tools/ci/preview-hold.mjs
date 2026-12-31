// @ts-check
import { spawnSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

export const USAGE = `preview-hold.sh

Keeps the job that owns develop's preview alive while the checks of the same run attempt use it, and
returns as soon as the last one has finished, so the cluster and its tunnel are destroyed right away. The checks
are the jobs whose name starts with "staging-checks (", and only those that ran in this attempt: after "Re-run
failed jobs" GitHub lists the jobs it did not run again too, as finished, with the times of the attempt before,
so a job counts when it started after this attempt did or has not finished. The hold also waits for the job
"preview-ready" of this attempt: the checks exist only once it has finished. The checks of a preview need only
preview-ready, as "staging-checks (perf I/N)" does, and wait on their runners for perf's shards (perf-wait.mjs);
should GitHub list perf's shards alone and finished, none cancelled nor skipped, the hold waits for the others.
A check still open but not running names itself "(no runner yet)": on a busy day it waits for one of the
account's runners.
The hold ends where its own job's time does: at the start of this attempt's job "preview", as GitHub lists it, plus
PREVIEW_JOB_SECONDS (1800, the job's timeout-minutes), less PREVIEW_AFTER_HOLD_SECONDS (120) for taking the preview
down. So the wait for perf's shards and a quick build leave the checks more, never the job: until its own job is
listed, the hold ends PREVIEW_HOLD_SECONDS (1320) after it started.
Environment: GITHUB_REPOSITORY, RUN_ID, RUN_ATTEMPT, GH_TOKEN (actions: read); PREVIEW_JOB_SECONDS,
PREVIEW_AFTER_HOLD_SECONDS, PREVIEW_HOLD_SECONDS and PREVIEW_HOLD_SLEEP (15).
Exit 0 when every check of this attempt passed (or none ran: this attempt only built the preview again).
Exit 3 when one failed, was cancelled or was skipped: the job then fails too, so that "Re-run failed jobs"
runs it again with the checks and they find a preview. Exit 1 when the hold timed out: the checks did not finish
in time. It says so, names the checks still open, and writes timed-out=true, seconds= and open= (their names) to
GITHUB_OUTPUT for the job's last step (failed-checks.sh). A check suite that does not fit is made faster or split
into shards, never given a longer limit.`;

export const JOB_SECONDS = 1800;
export const AFTER_HOLD_SECONDS = 120;
export const HOLD_SECONDS = 1320;

/**
 * @typedef {{ name: string, status: string, conclusion: string | null, started_at: string | null }} Job
 * @typedef {{ gateOpen: number, gateRan: number, all: number, open: number, bad: number, shardsDue: boolean, openNames: string[], listed: boolean, jobStarted: number | null }} State
 */

/** @type {State} */
export const UNKNOWN = {
  gateOpen: 1,
  gateRan: 1,
  all: 0,
  open: 0,
  bad: 0,
  shardsDue: false,
  openNames: [],
  listed: false,
  jobStarted: null,
};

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
  const open = checks.filter((job) => job.status !== 'completed');
  const own = mine.find((job) => job.name === 'preview' && job.status === 'in_progress');
  const ownStart = Date.parse(own?.started_at ?? '') / 1000;
  return {
    listed: true,
    jobStarted: Number.isFinite(ownStart) ? ownStart : null,
    openNames: open.map(
      (job) =>
        `${job.name.replace(/[\r\n]+/g, ' ')}${job.status === 'in_progress' ? '' : ' (no runner yet)'}`,
    ),
    gateOpen: gates.filter((job) => job.status !== 'completed').length,
    gateRan: gates.length,
    all: checks.length,
    open: open.length,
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

/** @param {State} state */
export function waitingFor(state) {
  if (!state.listed) return 'the jobs of this attempt could not be listed';
  if (state.gateOpen > 0) return 'the job preview-ready had not finished';
  if (state.open > 0)
    return `${state.open} of ${state.all} checks were still open: ${state.openNames.join(', ')}`;
  if (state.shardsDue)
    return `perf's ${state.all} shards had finished and GitHub listed none of the checks that follow them`;
  return 'no check of this attempt was listed';
}

/**
 * @typedef {{
 *   gh: (path: string) => string | null,
 *   output: (name: string, value: string) => void,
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
  const pause = Number(env.PREVIEW_HOLD_SLEEP || 15);
  const started = deps.now();
  const budget =
    Number(env.PREVIEW_JOB_SECONDS || JOB_SECONDS) -
    Number(env.PREVIEW_AFTER_HOLD_SECONDS || AFTER_HOLD_SECONDS);
  let deadline = started + Number(env.PREVIEW_HOLD_SECONDS || HOLD_SECONDS);
  let fromJob = false;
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
    if (!fromJob && state.jobStarted !== null) {
      deadline = state.jobStarted + budget;
      fromJob = true;
    }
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
    if (deps.now() >= deadline) {
      const held = deps.now() - started;
      const end = fromJob ? `, where its job's ${budget} s end` : '';
      deps.out(
        `::error::The hold timed out after ${held} s${end}: ${waitingFor(state)}. The preview is destroyed at this limit, so what an open check reports from here on is the missing preview. Make the slowest check faster or split it into more shards (docs/deployment.md § Shards).`,
      );
      deps.output('timed-out', 'true');
      deps.output('seconds', String(held));
      deps.output('open', state.openNames.join(', '));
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
  output: (name, value) => {
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${name}=${value}\n`);
  },
  now: () => Math.floor(Date.now() / 1000),
  sleep: (seconds) => sleep(seconds * 1000),
  out: (line) => console.log(line),
});

if (process.argv[1] === fileURLToPath(import.meta.url))
  process.exitCode = await main(process.argv.slice(2), process.env, realDeps());
