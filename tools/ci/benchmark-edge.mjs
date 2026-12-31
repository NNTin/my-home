// @ts-check
import { spawn } from 'node:child_process';
import { openSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const USAGE = `benchmark-edge.sh

Starts the edge stand-in (edge-stand-in.mjs) in front of a benchmark's cluster, in the background with its
output in LOG, and waits up to 60 s for it to answer /api/health/live with the commit REVISION.
Environment: EDGE_UPSTREAM (the cluster's web service), EDGE_PORT (the stand-in's port), LOG, REVISION,
PREVIEW_RELEASE (said once it answers).`;

export const REQUIRED = ['EDGE_UPSTREAM', 'EDGE_PORT', 'LOG', 'REVISION'];
export const WAIT_MS = 60_000;

/**
 * @typedef {{
 *   live: (url: string) => Promise<unknown>,
 *   now: () => number,
 *   sleep: (ms: number) => Promise<void>,
 * }} WaitDeps
 */

/**
 * @param {{ port: string, revision: string }} asked
 * @param {WaitDeps} deps
 * @returns {Promise<{ ok: boolean, message: string }>}
 */
export async function waitLive({ port, revision }, deps) {
  const url = `http://127.0.0.1:${port}/api/health/live`;
  const end = deps.now() + WAIT_MS;
  for (;;) {
    const answer = await deps.live(url).catch(() => undefined);
    if (answer !== undefined) {
      const commit = /** @type {{ commit?: unknown }} */ (answer).commit;
      return commit === revision
        ? { ok: true, message: `the cluster behind ${port} runs ${revision}` }
        : {
            ok: false,
            message: `the cluster behind ${port} runs ${String(commit)}, not ${revision}`,
          };
    }
    if (deps.now() >= end)
      return {
        ok: false,
        message: `the stand-in on ${port} did not answer within ${WAIT_MS / 1000} s`,
      };
    await deps.sleep(1000);
  }
}

/** @param {string} url */
async function live(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
  if (!response.ok) throw new Error(`${response.status}`);
  return response.json();
}

/** @param {Record<string, string | undefined>} env */
export async function main(env = process.env) {
  const missing = REQUIRED.find((name) => !env[name]);
  if (missing) {
    console.error(`benchmark-edge.sh: ${missing} is not set\n\n${USAGE}`);
    return 2;
  }
  const log = openSync(env.LOG ?? '', 'w');
  spawn(process.execPath, [fileURLToPath(new URL('edge-stand-in.mjs', import.meta.url))], {
    detached: true,
    stdio: ['ignore', log, log],
    env,
  }).unref();
  const result = await waitLive(
    { port: env.EDGE_PORT ?? '', revision: env.REVISION ?? '' },
    { live, now: () => Date.now(), sleep: (ms) => new Promise((done) => setTimeout(done, ms)) },
  );
  if (!result.ok) {
    console.log(`::error::${result.message} (its log: ${env.LOG})`);
    return 1;
  }
  console.log(
    `${result.message} as ${env.PREVIEW_RELEASE ?? 'an unnamed release'} behind the stand-in`,
  );
  return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = await main();
