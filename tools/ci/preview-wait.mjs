// @ts-check
import { spawnSync } from 'node:child_process';
import { Resolver } from 'node:dns/promises';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

export const USAGE = `preview-wait.sh <host> [<commit> <release>]

Waits until a pull request's preview answers on its public host, so that no check starts before it does:
1. the host has its DNS record. The zone's own nameservers are asked, found through Cloudflare's resolver over
   HTTPS: a resolver asked before the record exists remembers that the name is missing for the zone's negative
   TTL (30 minutes), longer than the deadline, and the runner's own resolver must not be asked before it exists;
2. with <commit> and <release>: https://<host>/api/health/live (public) states both, through the tunnel,
   PREVIEW_WAIT_STEADY (15) times in a row: a tunnel a few seconds old answers from one of Cloudflare's
   locations while another still answers 530, and one good answer would let a check start into that;
3. and, with a GitHub token for the site (GH_TOKEN), the page states both too, in /commit.txt and /release.txt,
   asked as a check asks (site-curl.sh preview).
Every step is a poll with one deadline for all of them, PREVIEW_WAIT_SECONDS (600) from the start, a try every
PREVIEW_WAIT_INTERVAL (1) seconds; it prints the seconds each step took ("time  preview/<step> N s").
SITE_CURL names another site-curl.sh (the tests).
Exit 0 when the preview answers, 1 when it does not within the deadline, 2 on a usage error.`;

/**
 * @typedef {{
 *   dns: (host: string) => Promise<string | null>,
 *   live: (host: string) => Promise<string | null>,
 *   page: (host: string, file: string) => string | null,
 *   now: () => number,
 *   sleep: (seconds: number) => Promise<void>,
 *   out: (line: string) => void,
 *   err: (line: string) => void,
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

/** @param {string | null} answer */
export function dnsAnswers(answer) {
  const json = /** @type {{ Answer?: unknown } | null} */ (parsed(answer));
  return Array.isArray(json?.Answer) ? json.Answer.length : 0;
}

/**
 * @param {string | null} answer
 * @returns {{ commit: unknown, release: unknown } | null}
 */
export function stated(answer) {
  const json = parsed(answer);
  if (typeof json !== 'object' || json === null || Array.isArray(json)) return null;
  const { commit = null, release = null } = /** @type {{ commit?: unknown, release?: unknown }} */ (
    json
  );
  return { commit, release };
}

/**
 * @param {string | null} answer
 * @param {number} type
 */
const records = (answer, type) => {
  const json = /** @type {{ Answer?: { type?: unknown, data?: unknown }[] } | null} */ (
    parsed(answer)
  );
  if (!Array.isArray(json?.Answer)) return [];
  return json.Answer.filter(
    (record) => record.type === type && typeof record.data === 'string',
  ).map((record) => String(record.data).replace(/\.$/, ''));
};

/**
 * @param {string} host
 * @param {{
 *   doh: (name: string, type: 'NS' | 'A') => Promise<string | null>,
 *   ask: (servers: string[], host: string) => Promise<string[] | null>,
 * }} lookup
 * @returns {Promise<string | null>}
 */
export async function authoritativeDns(host, { doh, ask }) {
  const labels = host.split('.');
  for (let at = 1; at < labels.length - 1; at++) {
    const names = records(await doh(labels.slice(at).join('.'), 'NS'), 2);
    if (names.length === 0) continue;
    const servers = (
      await Promise.all(names.map(async (name) => records(await doh(name, 'A'), 1)))
    ).flat();
    if (servers.length === 0) return null;
    const answers = await ask(servers, host);
    return answers && JSON.stringify({ Answer: answers.map((data) => ({ name: host, data })) });
  }
  return null;
}

/** @param {string[]} servers @param {string} host */
const askServers = async (servers, host) => {
  const resolver = new Resolver({ timeout: 3000, tries: 2 });
  resolver.setServers(servers);
  /** @param {unknown} error */
  const missing = (error) =>
    ['ENOTFOUND', 'ENODATA'].includes(String(/** @type {{ code?: unknown }} */ (error)?.code));
  try {
    return await resolver.resolve4(host);
  } catch (error) {
    if (!missing(error)) return null;
  }
  try {
    return await resolver.resolveCname(host);
  } catch (error) {
    return missing(error) ? [] : null;
  }
};

class Late extends Error {}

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
  if (args.length !== 1 && args.length !== 3) {
    deps.err(USAGE);
    return 2;
  }
  const [host = '', commit = '', release = ''] = args;
  const limit = Number(env.PREVIEW_WAIT_SECONDS || 600);
  const interval = Number(env.PREVIEW_WAIT_INTERVAL || 1);
  const steady = Number(env.PREVIEW_WAIT_STEADY || 15);
  const started = deps.now();
  let seen = '';

  /** @param {string} what */
  const late = (what) =>
    new Late(`::error::${host}: ${what} after ${limit} s. Last seen: ${seen || 'nothing'}.`);

  /**
   * @param {string} what
   * @param {string} step
   * @param {() => Promise<boolean>} probe
   * @param {number} times
   */
  const until = async (what, step, probe, times) => {
    const from = deps.now();
    let streak = 0;
    for (;;) {
      streak = (await probe()) ? streak + 1 : 0;
      if (streak >= times) break;
      if (deps.now() - started >= limit) {
        const error = late(what);
        if (step === 'api') error.message += ` It has to answer ${times} times in a row.`;
        error.message += ' See the preview job of this run.';
        throw error;
      }
      await deps.sleep(interval);
    }
    deps.out(`time  preview/${step} ${deps.now() - from} s`);
  };

  const resolves = async () => {
    const answers = dnsAnswers(await deps.dns(host));
    seen = `${answers} DNS answers`;
    return answers > 0;
  };
  const apiRuns = async () => {
    const state = stated(await deps.live(host));
    seen = `the api stated ${state ? JSON.stringify(state) : 'nothing'}`;
    return state !== null && state.commit === commit && state.release === release;
  };
  const pageRuns = async () => {
    const pageCommit = (deps.page(host, '/commit.txt') ?? '').replace(/\s/g, '');
    const pageRelease = (deps.page(host, '/release.txt') ?? '').replace(/\s/g, '');
    seen = `the page stated ${pageCommit || 'nothing'} as ${pageRelease || 'nothing'}`;
    return pageCommit === commit && pageRelease === release;
  };

  try {
    await until('has no DNS record', 'dns', resolves, 1);
    if (commit) {
      await until(`its api does not state ${commit} as ${release}`, 'api', apiRuns, steady);
      if (env.GH_TOKEN)
        await until(`its page does not state ${commit} as ${release}`, 'page', pageRuns, 1);
    }
  } catch (error) {
    if (!(error instanceof Late)) throw error;
    deps.out(error.message);
    return 1;
  }
  deps.out(`time  preview/public ${deps.now() - started} s`);
  deps.out(`https://${host} answers${commit ? ` as ${commit}, release ${release}` : ''}`);
  return 0;
}

/** @param {string} url @param {Record<string, string>} headers */
const get = async (url, headers) => {
  try {
    const response = await fetch(url, { headers, signal: AbortSignal.timeout(10_000) });
    return response.ok ? await response.text() : null;
  } catch {
    return null;
  }
};

/**
 * @param {Record<string, string | undefined>} env
 * @returns {Deps}
 */
export function realDeps(env) {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const siteCurl =
    env.SITE_CURL ||
    path.join(here, '../../.claude/skills/my-home-environments/scripts/site-curl.sh');
  return {
    dns: (host) =>
      authoritativeDns(host, {
        doh: (name, type) =>
          get(
            `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(name)}&type=${type}`,
            {
              accept: 'application/dns-json',
            },
          ),
        ask: askServers,
      }),
    live: (host) =>
      get(`https://${host}/api/health/live`, { 'user-agent': 'Mozilla/5.0 (my-home CI)' }),
    page: (host, file) => {
      const ran = spawnSync(siteCurl, ['preview', file], {
        encoding: 'utf8',
        env: { ...process.env, PREVIEW_HOST: host },
        stdio: ['ignore', 'pipe', 'ignore'],
      });
      return ran.status === 0 ? ran.stdout : null;
    },
    now: () => Math.floor(Date.now() / 1000),
    sleep: (seconds) => sleep(seconds * 1000),
    out: (line) => console.log(line),
    err: (line) => console.error(line),
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  process.exitCode = await main(process.argv.slice(2), process.env, realDeps(process.env));
