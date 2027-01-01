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
            With COMPARE_TO, the commit to compare with, each device and tier is two jobs, the first view and the
            whole house (desktop-fast) and the walk (desktop-fast-walk), each measuring both commits in turn on its
            runner (compare: true), with COMPARE_SETUP_MINUTES for the second cluster and every run twice; the
            what-ifs and the soak measure the head alone. Also gives sides=… for the publish job: head (HEAD, empty
            for the commit the run is on) and, with COMPARE_TO, base.
            Environment: RUNS (1 to 5), RUN_SECONDS (1 to 30), SOAK_SECONDS (0 to 600), WHAT_IFS (true or false),
            COMPARE_TO and HEAD (a branch, a tag or a commit; empty for none).
  baseline  downloads the artifact benchmark of the baseline run into BASELINE_DIR: BASELINE_RUN, or the last
            successful run of benchmark.yml on develop other than this one that measured its own commit alone
            (its benchmark.json has that commit and no comparison; a run with head or compare-to is left out, in
            BASELINE_DIR/<run>). Gives run=… and file=… (its
            benchmark.json) in GITHUB_OUTPUT, both empty when there is none: a missing baseline is a warning,
            never a failure.
            Environment: GH_TOKEN (actions: read), GITHUB_REPOSITORY, GITHUB_RUN_ID, BASELINE_RUN, BASELINE_DIR.`;

export const WORKFLOW = 'benchmark.yml';
export const ARTIFACT = 'benchmark';

/** @typedef {{ job: string, device: 'desktop' | 'phone', scenes: string, runs: number, timeout: number, compare?: true }} Job */
/** @typedef {{ side: 'head' | 'base', ref: string }} Side */

export const SETUP_MINUTES = 6;
export const COMPARE_SETUP_MINUTES = 2;
const ONCE = ['what-ifs', 'walk-what-ifs', 'soak'];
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
 * @param {{ scenes: string, runs: number, compare?: boolean }} job
 * @param {{ runSeconds: number, soakSeconds: number }} lengths
 */
export const jobMinutes = (job, { runSeconds, soakSeconds }) =>
  Math.ceil(
    SETUP_MINUTES +
      (job.compare ? COMPARE_SETUP_MINUTES : 0) +
      ((job.compare ? 2 : 1) *
        job.runs *
        runLimitSeconds(LIMITS, { scenes: job.scenes.split(','), runSeconds, soakSeconds })) /
        60,
  );

const TIER_SCENES = (/** @type {string} */ tier, paths = ['first', 'house', 'walk']) =>
  paths.map((path) => `${tier}-${path}`).join(',');

/**
 * @param {string | undefined} value
 * @param {string} name
 */
function ref(value, name) {
  const text = (value ?? '').trim();
  if (text !== '' && (!/^[A-Za-z0-9][\w./-]{0,99}$/.test(text) || text.includes('..')))
    throw new Error(`${name} is a branch, a tag or a commit, not '${value ?? ''}'`);
  return text;
}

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
 * @returns {{ runs: number, runSeconds: number, soakSeconds: number, whatIfs: boolean, compareTo: string, head: string, sides: Side[], jobs: Job[] }}
 */
export function plan(env) {
  const runs = whole(env.RUNS, 'runs', 1, 5);
  const runSeconds = whole(env.RUN_SECONDS, 'run-seconds', 1, 30);
  const soakSeconds = whole(env.SOAK_SECONDS, 'soak-seconds', 0, 600);
  if (!['true', 'false'].includes(env.WHAT_IFS ?? ''))
    throw new Error(`what-ifs is true or false, not '${env.WHAT_IFS ?? ''}'`);
  const whatIfs = env.WHAT_IFS === 'true';
  const compareTo = ref(env.COMPARE_TO, 'compare-to');
  const head = ref(env.HEAD, 'head');
  /** @type {Side[]} */
  const sides = [
    { side: 'head', ref: head },
    ...(compareTo ? [{ side: /** @type {const} */ ('base'), ref: compareTo }] : []),
  ];
  /** @type {Job[]} */
  const jobs = [];
  /**
   * @param {string} job
   * @param {'desktop' | 'phone'} device
   * @param {string} scenes
   * @param {boolean} [compare]
   */
  const add = (job, device, scenes, compare = false) => {
    const made = {
      job,
      device,
      scenes,
      runs: ONCE.includes(scenes) ? 1 : runs,
      ...(compare && { compare: /** @type {const} */ (true) }),
    };
    jobs.push({ ...made, timeout: jobMinutes(made, { runSeconds, soakSeconds }) });
  };
  for (const device of /** @type {const} */ (['desktop', 'phone']))
    for (const tier of ['fast', 'beautiful'])
      if (compareTo) {
        add(`${device}-${tier}`, device, TIER_SCENES(tier, ['first', 'house']), true);
        add(`${device}-${tier}-walk`, device, TIER_SCENES(tier, ['walk']), true);
      } else add(`${device}-${tier}`, device, TIER_SCENES(tier));
  if (whatIfs)
    for (const device of /** @type {const} */ (['desktop', 'phone'])) {
      add(`${device}-what-ifs`, device, 'what-ifs');
      add(`${device}-walk-what-ifs`, device, 'walk-what-ifs');
    }
  if (soakSeconds > 0) add('phone-soak', 'phone', 'soak');
  const long = jobs.filter(({ timeout }) => timeout > MOST_MINUTES);
  if (long.length)
    throw new Error(
      `${long.map(({ job, timeout }) => `${job} could take ${timeout} min`).join(', ')}, more than the ${MOST_MINUTES} a job may run: ask for fewer runs or shorter ones (${SETUP_MINUTES} min of set-up${compareTo ? `, ${COMPARE_SETUP_MINUTES} for the second cluster` : ''} and each run's limit of benchmark-limits.json${compareTo ? ', twice' : ''})`,
    );
  return { runs, runSeconds, soakSeconds, whatIfs, compareTo, head, sides, jobs };
}

/** @param {Job[]} jobs */
export const matrixOf = (jobs) => JSON.stringify({ include: jobs });

/**
 * @typedef {{
 *   gh: (args: string[]) => { ok: boolean, stdout: string, stderr: string },
 *   exists: (file: string) => boolean,
 *   read: (file: string) => string,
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
  /**
   * @param {string} run
   * @param {string} into
   */
  const fetch = (run, into) => {
    const fetched = deps.gh([
      'run',
      'download',
      run,
      '--repo',
      repo,
      '--name',
      ARTIFACT,
      '--dir',
      into,
    ]);
    const file = path.join(into, 'benchmark.json');
    if (fetched.ok && deps.exists(file)) return file;
    deps.warn(
      `the run ${run} has no artifact ${ARTIFACT} with a benchmark.json: no baseline${fetched.ok ? '' : ` (${fetched.stderr.trim()})`}`,
    );
    return undefined;
  };
  if (given !== '') {
    if (!/^\d+$/.test(given)) {
      deps.warn(`baseline-run is the id of a run, not '${given}': no baseline`);
      return none;
    }
    const file = fetch(given, dir);
    return file ? { run: given, file } : none;
  }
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
    'databaseId,headSha',
    '--jq',
    '.[] | "\\(.databaseId) \\(.headSha)"',
  ]);
  if (!listed.ok) {
    deps.warn(
      `could not list the runs of ${WORKFLOW} on develop: no baseline (${listed.stderr.trim()})`,
    );
    return none;
  }
  const candidates = listed.stdout
    .split('\n')
    .map((line) => /^(\d+) ([0-9a-f]{40})$/.exec(line.trim()))
    .flatMap((match) => (match && match[1] !== env.GITHUB_RUN_ID ? [[match[1], match[2]]] : []));
  /** @type {string[]} */
  const skipped = [];
  const skip = () =>
    skipped.length &&
    deps.warn(
      `left out as a baseline: the run${skipped.length > 1 ? 's' : ''} ${skipped.join(', ')}, which measured another commit than its own or compared two (compare-to, head)`,
    );
  for (const [run = '', sha] of candidates) {
    const file = fetch(run, path.join(dir, run));
    if (!file) return none;
    const value = /** @type {{ commit?: unknown, comparison?: unknown } | undefined} */ (
      parsed(deps.read(file))
    );
    if (value && value.comparison === undefined && value.commit === sha) {
      skip();
      return { run, file };
    }
    skipped.push(run);
  }
  skip();
  return none;
}

/** @param {string} text */
function parsed(text) {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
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
      const planned = plan(env);
      output({ matrix: matrixOf(planned.jobs), sides: JSON.stringify(planned.sides) });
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
        read: (file) => readFileSync(file, 'utf8'),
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
