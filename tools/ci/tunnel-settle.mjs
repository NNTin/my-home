// @ts-check
import { appendFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

export const USAGE = `tunnel-settle.sh <host> <connected at, in seconds since 1970>

Waits until a preview's tunnel has settled, before anything answers through it. For a minute or two after
cloudflared registers, Cloudflare's locations may still answer the tunnel's host with 530 now and then, also
after many good answers in a row. A check that starts then gets a 530 for one of its requests. So the job
connects the tunnel first and starts the stand-in, and with it the answers, only after this wait: until then
cloudflared answers 502 itself, and preview-ready, and with it every check, keeps waiting.
It asks https://<host>/api/health/live every TUNNEL_SETTLE_INTERVAL (2) seconds and returns when the tunnel is at
least TUNNEL_SETTLE_AGE (180) seconds old and no request had a 530 or no answer for TUNNEL_SETTLE_QUIET (30)
seconds. At TUNNEL_SETTLE_MOST (420) seconds old it stops waiting with a warning. It prints the time it waited
("time  preview/tunnel-settle N s"), the answers it had, and the age of the tunnel at the last 530.
Exit 0 when it stopped waiting, 2 on a usage error.`;

export const AGE = 180;
export const QUIET = 30;
export const MOST = 420;

/**
 * @param {number} status
 * @returns {boolean}
 */
export const flickered = (status) => status === 530 || status === 0;

/**
 * @param {{ age: number, lastFlicker: number | null, quiet: number, least: number }} at
 * @returns {boolean}
 */
export const settled = ({ age, lastFlicker, quiet, least }) =>
  age >= least && (lastFlicker === null || age - lastFlicker >= quiet);

/** @param {Map<number, number>} answers */
export const tally = (answers) =>
  [...answers.entries()]
    .sort(([a], [b]) => a - b)
    .map(([status, count]) => `${status === 0 ? 'no answer' : status} × ${count}`)
    .join(', ') || 'none';

/**
 * @typedef {{
 *   status: (host: string) => Promise<number>,
 *   now: () => number,
 *   sleep: (seconds: number) => Promise<void>,
 *   out: (line: string) => void,
 *   err: (line: string) => void,
 * }} Deps
 */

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
  const [host = '', connectedText = ''] = args;
  const connected = Number(connectedText);
  if (args.length !== 2 || !host || !Number.isInteger(connected) || connected <= 0) {
    deps.err(USAGE);
    return 2;
  }
  const least = Number(env.TUNNEL_SETTLE_AGE || AGE);
  const quiet = Number(env.TUNNEL_SETTLE_QUIET || QUIET);
  const most = Number(env.TUNNEL_SETTLE_MOST || MOST);
  const interval = Number(env.TUNNEL_SETTLE_INTERVAL || 2);
  const started = deps.now();
  /** @type {Map<number, number>} */
  const answers = new Map();
  /** @type {number | null} */
  let lastFlicker = null;
  for (;;) {
    const status = await deps.status(host);
    const age = deps.now() - connected;
    answers.set(status, (answers.get(status) ?? 0) + 1);
    if (flickered(status)) lastFlicker = age;
    const done = settled({ age, lastFlicker, quiet, least });
    if (done || age >= most) {
      if (!done)
        deps.out(
          `::warning::the tunnel still had a 530 or no answer at ${lastFlicker} s, after ${most} s: the checks start into it`,
        );
      deps.out(`time  preview/tunnel-settle ${deps.now() - started} s`);
      deps.out(`tunnel  ${age} s old; its answers while it settled: ${tally(answers)}`);
      if (lastFlicker !== null)
        deps.out(`tunnel  the last 530 or request without an answer came at ${lastFlicker} s`);
      return 0;
    }
    await deps.sleep(interval);
  }
}

/** @param {string} host */
const status = async (host) => {
  try {
    const response = await fetch(`https://${host}/api/health/live`, {
      headers: { 'user-agent': 'Mozilla/5.0 (my-home CI)' },
      redirect: 'manual',
      signal: AbortSignal.timeout(5000),
    });
    await response.body?.cancel();
    return response.status;
  } catch {
    return 0;
  }
};

/** @returns {Deps} */
export const realDeps = () => ({
  status,
  now: () => Math.floor(Date.now() / 1000),
  sleep: (seconds) => sleep(seconds * 1000),
  out: (line) => {
    console.log(line);
    if (line.startsWith('time  ') && process.env.GITHUB_STEP_SUMMARY)
      appendFileSync(process.env.GITHUB_STEP_SUMMARY, `The tunnel settled: ${line.slice(6)}.\n`);
  },
  err: (line) => console.error(line),
});

if (process.argv[1] === fileURLToPath(import.meta.url))
  process.exitCode = await main(process.argv.slice(2), process.env, realDeps());
