// @ts-check
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

export const USAGE = `chart-push.mjs <chart.tgz> <oci://registry/repository>

Pushes a packaged chart with helm push (after helm registry login) and prints the output of the push that succeeded
on stdout, which is what chart-release.sh and a digest grep read. A registry answers a push it has not finished
with errors that pass on their own: GHCR has uploaded the blobs and the manifest and then not found the manifest
to tag it ("failed to perform \\"Tag\\" on destination: sha256:…: not found"), or a 5xx, a 429, a reset or a timeout.
Such a push is tried again, CHART_PUSH_ATTEMPTS (4) times in all, waiting CHART_PUSH_PAUSE_SECONDS (5) and twice as
long before each later one. Pushing the same .tgz again uploads the same bytes, so a later attempt names the same
digest. A refusal (401, 403, denied, unauthorized) or a missing file is not tried again.
The output of every failed attempt goes to stderr.
Exit 0 when an attempt pushed, 1 when none did (with the last error), 2 on a wrong argument.`;

export const ATTEMPTS = 4;
export const PAUSE_SECONDS = 5;

const PASSING = [
  /failed to perform "Tag"/i,
  /\bnot found\b/i,
  /manifest unknown/i,
  /blob unknown/i,
  /\b(?:500|502|503|504|429)\b/,
  /too many requests/i,
  /internal server error|bad gateway|service unavailable|gateway timeout/i,
  /unexpected EOF|connection reset|connection refused|broken pipe/i,
  /i\/o timeout|timed out|deadline exceeded|TLS handshake timeout/i,
];
const REFUSED = [/\b(?:401|403)\b/, /unauthorized|denied|forbidden/i, /no such file or directory/i];

/** @param {string} output */
export const passes = (output) =>
  !REFUSED.some((pattern) => pattern.test(output)) &&
  PASSING.some((pattern) => pattern.test(output));

/** @param {NodeJS.ProcessEnv} env @param {string} name @param {number} fallback */
const numberOf = (env, name, fallback) => {
  const value = Number(env[name] ?? fallback);
  if (!Number.isFinite(value) || value < 0)
    throw new Error(`${name} is not a number: ${env[name]}`);
  return value;
};

/**
 * @typedef {{ code: number, output: string }} Pushed
 * @typedef {{
 *   helm: (args: string[]) => Promise<Pushed>,
 *   sleep: (seconds: number) => Promise<void>,
 *   out: (text: string) => void,
 *   err: (text: string) => void,
 * }} Deps
 */

/** @param {string} text */
const line = (text) => (text.endsWith('\n') ? text : `${text}\n`);

/**
 * @param {string[]} argv
 * @param {NodeJS.ProcessEnv} env
 * @param {Deps} deps
 */
export async function main(argv, env, deps) {
  if (argv.includes('--help')) {
    deps.out(line(USAGE));
    return 0;
  }
  let attempts, pause;
  try {
    if (argv.length !== 2 || !argv[1]?.startsWith('oci://'))
      throw new Error('a chart .tgz and an oci:// destination are needed');
    attempts = Math.max(1, Math.floor(numberOf(env, 'CHART_PUSH_ATTEMPTS', ATTEMPTS)));
    pause = numberOf(env, 'CHART_PUSH_PAUSE_SECONDS', PAUSE_SECONDS);
  } catch (error) {
    deps.err(line(error instanceof Error ? error.message : String(error)));
    return 2;
  }
  const args = ['push', ...argv];
  let last = '';
  for (let attempt = 1; attempt <= attempts; attempt++) {
    deps.err(`attempt ${attempt} of ${attempts}: helm ${args.join(' ')}\n`);
    const { code, output } = await deps.helm(args);
    if (code === 0) {
      deps.out(line(output));
      return 0;
    }
    last = output.trim();
    deps.err(line(output));
    if (!passes(output)) {
      deps.err(`::error::helm push failed with an error that does not pass on its own: ${last}\n`);
      return 1;
    }
    if (attempt < attempts) {
      const wait = pause * 2 ** (attempt - 1);
      deps.err(`the registry has not taken the chart yet, trying again in ${wait} s\n`);
      await deps.sleep(wait);
    }
  }
  deps.err(`::error::helm push failed in ${attempts} attempts, the last with: ${last}\n`);
  return 1;
}

/** @param {string[]} args @returns {Promise<Pushed>} */
const runHelm = (args) =>
  new Promise((resolve) => {
    const child = spawn('helm', args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    child.stdout.on('data', (chunk) => (output += chunk));
    child.stderr.on('data', (chunk) => (output += chunk));
    child.on('error', (error) => resolve({ code: 1, output: `${output}${error.message}` }));
    child.on('close', (code) => resolve({ code: code ?? 1, output }));
  });

/** @returns {Deps} */
export const realDeps = () => ({
  helm: runHelm,
  sleep: (seconds) => sleep(seconds * 1000),
  out: (text) => process.stdout.write(text),
  err: (text) => process.stderr.write(text),
});

if (process.argv[1] === fileURLToPath(import.meta.url))
  process.exitCode = await main(process.argv.slice(2), process.env, realDeps());
