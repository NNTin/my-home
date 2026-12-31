// @ts-check
import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runLimitSeconds } from '../../.claude/skills/my-home-environments/scripts/benchmark-job.mjs';
import { MOST_MINUTES } from './check-timeouts.mjs';

export const USAGE = `benchmark-plan.mjs matrix | baseline

The plan of a run of benchmark.yml (docs/ci.md § The rendering benchmark).
  matrix    the jobs of the run from its inputs, as the JSON of a matrix (matrix=… in GITHUB_OUTPUT): the four
            jobs of a device and a tier, desktop-what-ifs and phone-what-ifs with WHAT_IFS=true, and phone-soak
            with SOAK_SECONDS above 0, each with the runs it makes (the what-ifs and the soak once) and its
            timeout: SETUP_MINUTES for the cluster and the browser plus each run's limit (benchmark-limits.json).
            Refuses an input out of its range, and a job whose timeout would pass MOST_MINUTES of check-timeouts.
            Environment: RUNS (1 to 5), RUN_SECONDS (1 to 30), SOAK_SECONDS (0 to 600), WHAT_IFS (true or false).
  baseline  downloads the artifact benchmark of the baseline run into BASELINE_DIR: BASELINE_RUN, or the last
            successful run of benchmark.yml on develop other than this one. Gives run=… and file=… (its
            benchmark.json) in GITHUB_OUTPUT, both empty when there is none: a missing baseline is a warning,
            never a failure.
            Environment: GH_TOKEN (actions: read), GITHUB_REPOSITORY, GITHUB_RUN_ID, BASELINE_RUN, BASELINE_DIR.`;

export const WORKFLOW = 'benchmark.yml';
export const ARTIFACT = 'benchmark';

/** @typedef {{ job: string, device: 'desktop' | 'phone', scenes: string, runs: number, timeout: number }} Job */

export const SETUP_MINUTES = 6;
const ONCE = ['what-ifs', 'soak'];
const LIMITS = JSON.parse(
  readFileSync(
    new URL(
      '../../.claude/skills/my-home-environments/scripts/benchmark-limits.json',
      import.meta.url,
    ),
    'utf8',
  ),
);

/**
 * @param {{ scenes: string, runs: number }} job
 * @param {{ runSeconds: number, soakSeconds: number }} lengths
 */
export const jobMinutes = (job, { runSeconds, soakSeconds }) =>
  Math.ceil(
    SETUP_MINUTES +
      (job.runs *
        runLimitSeconds(LIMITS, { scenes: job.scenes.split(','), runSeconds, soakSeconds })) /
        60,
  );

const TIER_SCENES = (/** @type {string} */ tier) =>
  ['first', 'house', 'walk'].map((path) => `${tier}-${path}`).join(',');

/**
 * @param {string | undefined} value
 * @param {string} name
 * @param {number} least
 * @param {number} most
 */
function whole(value, name, least, most) {
  const text = (value ?? '').trim();
  if (!/^\d+$/.test(text) || Number(text) < least || Number(text) > most)
    throw new Error(`${name} is a whole number from ${least} to ${most}, not '${value ?? ''}'`);
  return Number(text);
}

/**
 * @param {Record<string, string | undefined>} env
 * @returns {{ runs: number, runSeconds: number, soakSeconds: number, whatIfs: boolean, jobs: Job[] }}
 */
export function plan(env) {
  const runs = whole(env.RUNS, 'runs', 1, 5);
  const runSeconds = whole(env.RUN_SECONDS, 'run-seconds', 1, 30);
  const soakSeconds = whole(env.SOAK_SECONDS, 'soak-seconds', 0, 600);
  if (!['true', 'false'].includes(env.WHAT_IFS ?? ''))
    throw new Error(`what-ifs is true or false, not '${env.WHAT_IFS ?? ''}'`);
  const whatIfs = env.WHAT_IFS === 'true';
  /** @type {Job[]} */
  const jobs = [];
  /**
   * @param {string} job
   * @param {'desktop' | 'phone'} device
   * @param {string} scenes
   */
  const add = (job, device, scenes) => {
    const made = { job, device, scenes, runs: ONCE.includes(scenes) ? 1 : runs };
    jobs.push({ ...made, timeout: jobMinutes(made, { runSeconds, soakSeconds }) });
  };
  for (const device of /** @type {const} */ (['desktop', 'phone']))
    for (const tier of ['fast', 'beautiful']) add(`${device}-${tier}`, device, TIER_SCENES(tier));
  if (whatIfs)
    for (const device of /** @type {const} */ (['desktop', 'phone']))
      add(`${device}-what-ifs`, device, 'what-ifs');
  if (soakSeconds > 0) add('phone-soak', 'phone', 'soak');
  const long = jobs.filter(({ timeout }) => timeout > MOST_MINUTES);
  if (long.length)
    throw new Error(
      `${long.map(({ job, timeout }) => `${job} could take ${timeout} min`).join(', ')}, more than the ${MOST_MINUTES} a job may run: ask for fewer runs or shorter ones (${SETUP_MINUTES} min of set-up and each run's limit of benchmark-limits.json)`,
    );
  return { runs, runSeconds, soakSeconds, whatIfs, jobs };
}

/** @param {Job[]} jobs */
export const matrixOf = (jobs) => JSON.stringify({ include: jobs });

/**
 * @typedef {{
 *   gh: (args: string[]) => { ok: boolean, stdout: string, stderr: string },
 *   exists: (file: string) => boolean,
 *   warn: (line: string) => void,
 * }} BaselineDeps
 */

/**
 * @param {Record<string, string | undefined>} env
 * @param {BaselineDeps} deps
 * @returns {{ run: string, file: string }}
 */
export function baseline(env, deps) {
  const none = { run: '', file: '' };
  const repo = env.GITHUB_REPOSITORY ?? '';
  const dir = env.BASELINE_DIR ?? 'baseline';
  const given = (env.BASELINE_RUN ?? '').trim();
  let run = given;
  if (given !== '' && !/^\d+$/.test(given)) {
    deps.warn(`baseline-run is the id of a run, not '${given}': no baseline`);
    return none;
  }
  if (run === '') {
    const listed = deps.gh([
      'run',
      'list',
      '--repo',
      repo,
      '--workflow',
      WORKFLOW,
      '--branch',
      'develop',
      '--status',
      'success',
      '--limit',
      '20',
      '--json',
      'databaseId',
      '--jq',
      '.[].databaseId',
    ]);
    if (!listed.ok) {
      deps.warn(
        `could not list the runs of ${WORKFLOW} on develop: no baseline (${listed.stderr.trim()})`,
      );
      return none;
    }
    run =
      listed.stdout
        .split('\n')
        .map((line) => line.trim())
        .find((id) => /^\d+$/.test(id) && id !== env.GITHUB_RUN_ID) ?? '';
    if (run === '') return none;
  }
  const fetched = deps.gh([
    'run',
    'download',
    run,
    '--repo',
    repo,
    '--name',
    ARTIFACT,
    '--dir',
    dir,
  ]);
  const file = path.join(dir, 'benchmark.json');
  if (!fetched.ok || !deps.exists(file)) {
    deps.warn(
      `the run ${run} has no artifact ${ARTIFACT} with a benchmark.json: no baseline${fetched.ok ? '' : ` (${fetched.stderr.trim()})`}`,
    );
    return none;
  }
  return { run, file };
}

/** @param {string[]} args */
const gh = (args) => {
  const ran = spawnSync('gh', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  return { ok: ran.status === 0, stdout: ran.stdout ?? '', stderr: ran.stderr ?? '' };
};

/**
 * @param {string[]} argv
 * @param {Record<string, string | undefined>} env
 */
export function main(argv, env = process.env) {
  const [command] = argv;
  /** @param {Record<string, string>} values */
  const output = (values) => {
    for (const [key, value] of Object.entries(values)) {
      console.log(`${key}=${value}`);
      if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, `${key}=${value}\n`);
    }
  };
  if (command === 'matrix') {
    try {
      output({ matrix: matrixOf(plan(env).jobs) });
    } catch (error) {
      console.error(`::error::${error instanceof Error ? error.message : String(error)}`);
      return 1;
    }
    return 0;
  }
  if (command === 'baseline') {
    output(
      baseline(env, {
        gh,
        exists: existsSync,
        warn: (line) => console.log(`::warning::${line}`),
      }),
    );
    return 0;
  }
  console.error(USAGE);
  return command === '--help' ? 0 : 2;
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  process.exitCode = main(process.argv.slice(2));
