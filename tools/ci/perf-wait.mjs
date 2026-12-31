// @ts-check
import { fileURLToPath } from 'node:url';
import { PERF, realDeps } from './preview-hold.mjs';

export const USAGE = `perf-wait.mjs

Waits until no shard of perf ("staging-checks (perf I/N)") is still open, so that perf measures alone. On a preview
the checks need only the job preview-ready, as perf does: GitHub creates them together, so the checks queue for
their runners while perf runs and wait on them here, and a wait for a runner on a busy day falls into perf's time
instead of after it. Every shard I of N is waited for until GitHub lists it finished: between one shard
finishing and the next being listed (on staging they run one after the other), the next one is "(not listed yet)".
A shard that finished is done, also one of the attempt before: after "Re-run failed jobs" a
perf that passed then is not waited for. On staging, where perf's shards run one after the other, the job
perf-gate runs it before the checks start, and each check runs it too: it returns at once unless the gate gave up.
Environment: GITHUB_REPOSITORY, RUN_ID, RUN_ATTEMPT, GH_TOKEN (actions: read); PERF_WAIT_SLEEP (10);
PERF_WAIT_SECONDS (none: the job's timeout-minutes bounds the wait).
Exit 0 once perf's shards have finished, whatever their result: the checks run after a failed perf too. Exit 0
as well at PERF_WAIT_SECONDS, with a warning that names the shards still open: perf-gate gives up before its job
does, so that the checks still run, and each check waits for the rest of perf on its own runner.`;

/**
 * @typedef {{ name: string, status: string }} Job
 */

/** @param {unknown} value */
const isJob = (value) =>
  typeof value === 'object' &&
  value !== null &&
  typeof (/** @type {Job} */ (value).name) === 'string' &&
  typeof (/** @type {Job} */ (value).status) === 'string';

/**
 * @param {unknown} listing
 * @returns {string[] | null}
 */
export function openPerf(listing) {
  const jobs = /** @type {{ jobs?: unknown }} */ (listing ?? {}).jobs;
  if (!Array.isArray(jobs) || !jobs.every(isJob)) return null;
  const perf = /** @type {Job[]} */ (jobs)
    .map((job) => ({ ...job, name: job.name.split(' / ').at(-1) ?? job.name }))
    .filter((job) => job.name.startsWith(PERF));
  const shards = Math.max(
    0,
    ...perf.map((job) => Number(/ (\d+)\/(\d+)\)$/.exec(job.name)?.[2] ?? 0)),
  );
  const missing = Array.from({ length: shards }, (_, index) => `${PERF}${index + 1}/${shards})`)
    .filter((name) => !perf.some((job) => job.name === name))
    .map((name) => `${name} (not listed yet)`);
  return [...perf.filter((job) => job.status !== 'completed').map((job) => job.name), ...missing];
}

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
 * @param {Pick<import('./preview-hold.mjs').Deps, 'gh' | 'now' | 'sleep' | 'out'>} deps
 */
export async function main(args, env, deps) {
  if (args[0] === '--help') {
    deps.out(USAGE);
    return 0;
  }
  const pause = Number(env.PERF_WAIT_SLEEP || 10);
  const started = deps.now();
  const limit = Number(env.PERF_WAIT_SECONDS || Infinity);
  const jobs = `repos/${env.GITHUB_REPOSITORY}/actions/runs/${env.RUN_ID}/attempts/${env.RUN_ATTEMPT}/jobs?per_page=100`;
  let said = '';
  for (;;) {
    const open = openPerf(parsed(deps.gh(jobs)));
    if (open !== null && open.length === 0) {
      deps.out(`perf's shards have finished: the check starts after ${deps.now() - started} s`);
      return 0;
    }
    const now =
      open === null
        ? 'the jobs of this attempt could not be listed'
        : `waiting for ${open.join(', ')}`;
    if (deps.now() - started >= limit) {
      deps.out(
        `::warning::perf's shards had not finished after ${limit} s (${now}): the checks start, and each waits for the rest of perf on its own runner`,
      );
      return 0;
    }
    if (now !== said) deps.out(now);
    said = now;
    await deps.sleep(pause);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  process.exitCode = await main(process.argv.slice(2), process.env, realDeps());
