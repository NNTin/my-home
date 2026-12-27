// @ts-check
import { spawn, spawnSync } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

export const USAGE = `fetch.mjs [REVISION...]

Fetches into a depth-1 checkout what a job's git commands need, and only that: the history of each REVISION, a
commit sha or a branch name (a branch lands in refs/remotes/origin/<branch>), without file contents (git fetches
a file's contents when a command reads it) and without tags. A shallow checkout is unshallowed. An empty
REVISION is skipped, so an unset event field may be passed.
Each attempt has FETCH_SECONDS (60); a stalled one is stopped and the fetch is tried again, FETCH_ATTEMPTS (3)
times with FETCH_PAUSE_SECONDS (5) between them. The longest wait is FETCH_ATTEMPTS * (FETCH_SECONDS +
FETCH_PAUSE_SECONDS) seconds, and a job's timeout-minutes is sized from it.
Exit 0 when an attempt fetched, 1 when every attempt failed or stalled, 2 on a wrong argument.`;

export const SECONDS = 60;
export const ATTEMPTS = 3;
export const PAUSE_SECONDS = 5;
const GRACE_MS = 5000;

/** @param {string} revision */
export const refspecOf = (revision) => {
  if (/^[0-9a-f]{40}$/.test(revision)) return revision;
  if (/^[\w./-]+$/.test(revision) && !revision.startsWith('-'))
    return `+refs/heads/${revision}:refs/remotes/origin/${revision}`;
  throw new Error(`not a commit sha or a branch name: ${revision}`);
};

/**
 * @param {string[]} revisions
 * @param {boolean} shallow
 */
export const fetchArgs = (revisions, shallow) => [
  'fetch',
  '--no-tags',
  '--filter=blob:none',
  ...(shallow ? ['--unshallow'] : []),
  'origin',
  ...new Set(revisions.filter((revision) => revision !== '').map(refspecOf)),
];

/** @param {NodeJS.ProcessEnv} env @param {string} name @param {number} fallback */
const numberOf = (env, name, fallback) => {
  const value = Number(env[name] ?? fallback);
  if (!Number.isFinite(value) || value < 0)
    throw new Error(`${name} is not a number of seconds: ${env[name]}`);
  return value;
};

/**
 * @typedef {'fetched' | 'failed' | 'stalled'} Outcome
 * @typedef {{
 *   shallow: () => boolean,
 *   git: (args: string[], seconds: number) => Promise<Outcome>,
 *   sleep: (seconds: number) => Promise<void>,
 *   out: (line: string) => void,
 * }} Deps
 */

/**
 * @param {string[]} argv
 * @param {NodeJS.ProcessEnv} env
 * @param {Deps} deps
 */
export async function main(argv, env, deps) {
  if (argv.includes('--help')) {
    deps.out(USAGE);
    return 0;
  }
  /** @type {{ seconds: number, attempts: number, pause: number, refs: string[] }} */
  let plan;
  try {
    plan = {
      seconds: numberOf(env, 'FETCH_SECONDS', SECONDS),
      attempts: Math.max(1, Math.floor(numberOf(env, 'FETCH_ATTEMPTS', ATTEMPTS))),
      pause: numberOf(env, 'FETCH_PAUSE_SECONDS', PAUSE_SECONDS),
      refs: fetchArgs(argv, false).slice(4),
    };
  } catch (error) {
    deps.out(error instanceof Error ? error.message : String(error));
    return 2;
  }
  if (plan.refs.length === 0) {
    deps.out('nothing to fetch');
    return 0;
  }
  for (let attempt = 1; attempt <= plan.attempts; attempt++) {
    const args = fetchArgs(argv, deps.shallow());
    deps.out(`attempt ${attempt} of ${plan.attempts}: git ${args.join(' ')}`);
    const outcome = await deps.git(args, plan.seconds);
    if (outcome === 'fetched') return 0;
    deps.out(
      outcome === 'stalled'
        ? `the fetch stalled for ${plan.seconds} s and was stopped`
        : 'the fetch failed',
    );
    if (attempt < plan.attempts) await deps.sleep(plan.pause);
  }
  deps.out(`no fetch in ${plan.attempts} attempts`);
  return 1;
}

/** @param {number} pid @param {NodeJS.Signals} signal */
const signalGroup = (pid, signal) => {
  try {
    process.kill(-pid, signal);
  } catch {
    return;
  }
};

/** @param {string[]} args @param {number} seconds @returns {Promise<Outcome>} */
const runGit = (args, seconds) =>
  new Promise((resolve) => {
    const child = spawn('git', args, { stdio: 'inherit', detached: true });
    let stalled = false;
    const stop = setTimeout(() => {
      stalled = true;
      if (child.pid === undefined) return;
      signalGroup(child.pid, 'SIGTERM');
      setTimeout(
        () => child.pid !== undefined && signalGroup(child.pid, 'SIGKILL'),
        GRACE_MS,
      ).unref();
    }, seconds * 1000);
    child.on('error', () => {
      clearTimeout(stop);
      resolve('failed');
    });
    child.on('exit', (code) => {
      clearTimeout(stop);
      if (stalled) resolve('stalled');
      else resolve(code === 0 ? 'fetched' : 'failed');
    });
  });

/** @returns {Deps} */
export const realDeps = () => ({
  shallow: () =>
    spawnSync('git', ['rev-parse', '--is-shallow-repository'], {
      encoding: 'utf8',
    }).stdout.trim() === 'true',
  git: runGit,
  sleep: (seconds) => sleep(seconds * 1000),
  out: (line) => console.log(line),
});

if (process.argv[1] === fileURLToPath(import.meta.url))
  process.exitCode = await main(process.argv.slice(2), process.env, realDeps());
