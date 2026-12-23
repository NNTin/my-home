// @ts-check
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

export const USAGE = `nightly-on-nuc.sh

Runs the nightly from the NUC that hosts staging, inside the shared heavy-job slot (ao-heavy), so that no other
heavy job on the NUC runs while the night checks staging. It dispatches nightly.yml on main, finds the run it
started, and holds the slot until that run ends. Then it reads the night's one result, which the run's last job
\`night\` keeps as the artifact \`night\` (night.json). Its last line is that result and the run's address:
  nightly pass https://github.com/<repo>/actions/runs/<id>
  nightly not-counted …   the night could not judge a lane on staging: no pass, and nothing about main
  nightly fail …          a lane failed, or lanes were not counted two nights in a row: fix it before new work
  nightly cancelled …, nightly unfinished …
NIGHTLY_POLL_SECONDS (60) between two looks at the run, NIGHTLY_MOST_MINUTES (120) before it gives up.
Exit 0 when the night passed, 6 when it was not counted, 1 when it failed, was cancelled, left no result or
was not over in time, 3 when it could not dispatch or find the run, 2 on a usage error.`;

/**
 * @typedef {{
 *   gh: (args: string[]) => { status: number, stdout: string },
 *   night: (run: number) => string | undefined,
 *   now: () => number,
 *   sleep: (seconds: number) => Promise<void>,
 *   out: (line: string) => void,
 *   err: (line: string) => void,
 * }} Deps
 */

const FIND_SECONDS = 120;
const SKEW_MS = 60_000;

/** @param {string} text */
const parsed = (text) => {
  try {
    return /** @type {unknown} */ (JSON.parse(text));
  } catch {
    return undefined;
  }
};

/**
 * @param {string} listed
 * @param {number} since
 * @returns {{ id: number, url: string } | undefined}
 */
export function startedRun(listed, since) {
  const runs = parsed(listed);
  if (!Array.isArray(runs)) return undefined;
  const ours = runs
    .map((run) => /** @type {{ databaseId?: unknown, createdAt?: unknown, url?: unknown }} */ (run))
    .filter(
      (run) =>
        typeof run.databaseId === 'number' &&
        typeof run.url === 'string' &&
        typeof run.createdAt === 'string' &&
        Date.parse(run.createdAt) >= since - SKEW_MS,
    )
    .sort((a, b) => Date.parse(String(a.createdAt)) - Date.parse(String(b.createdAt)));
  const first = ours[0];
  return first ? { id: Number(first.databaseId), url: String(first.url) } : undefined;
}

/**
 * @param {string} viewed
 * @returns {{ done: boolean, conclusion: string } | undefined}
 */
export function runState(viewed) {
  const run = /** @type {{ status?: unknown, conclusion?: unknown } | undefined} */ (
    parsed(viewed)
  );
  if (typeof run?.status !== 'string') return undefined;
  return {
    done: run.status === 'completed',
    conclusion: typeof run.conclusion === 'string' && run.conclusion ? run.conclusion : 'none',
  };
}

/**
 * @param {string} conclusion
 * @param {string | undefined} recorded
 * @returns {{ word: string, code: number, note?: string }}
 */
export function nightResult(conclusion, recorded) {
  const night = /** @type {{ result?: unknown } | undefined} */ (
    recorded === undefined ? undefined : parsed(recorded)
  );
  const result = night?.result;
  if (conclusion !== 'success')
    return { word: conclusion === 'failure' ? 'fail' : conclusion, code: 1 };
  if (result === 'pass') return { word: 'pass', code: 0 };
  if (result === 'not-counted') return { word: 'not-counted', code: 6 };
  return {
    word: 'fail',
    code: 1,
    note:
      result === 'fail'
        ? 'the run is green, but its result says fail: read the job night'
        : 'the run is green, but left no result to read (the artifact night of its job night)',
  };
}

/** @param {string | undefined} value @param {number} fallback */
const positive = (value, fallback) => {
  const n = Number(value);
  return value !== undefined && Number.isFinite(n) && n > 0 ? n : fallback;
};

/**
 * @param {string[]} args
 * @param {Record<string, string | undefined>} env
 * @param {Deps} deps
 */
export async function main(args, env, deps) {
  if (args[0] === '--help') {
    deps.out(USAGE);
    return 0;
  }
  if (args.length) {
    deps.err(USAGE);
    return 2;
  }
  const poll = positive(env.NIGHTLY_POLL_SECONDS, 60);
  const most = positive(env.NIGHTLY_MOST_MINUTES, 120) * 60;
  const since = deps.now();
  if (deps.gh(['workflow', 'run', 'nightly.yml', '--ref', 'main']).status !== 0) {
    deps.err('nightly could not be dispatched: gh workflow run nightly.yml failed');
    return 3;
  }
  let run;
  for (let waited = 0; !run; waited += 5) {
    if (waited >= FIND_SECONDS) {
      deps.err(`nightly was dispatched, but no run of it showed up within ${FIND_SECONDS} s`);
      return 3;
    }
    await deps.sleep(5);
    const listed = deps.gh([
      'run',
      'list',
      '--workflow',
      'nightly.yml',
      '--event',
      'workflow_dispatch',
      '--branch',
      'main',
      '--limit',
      '10',
      '--json',
      'databaseId,createdAt,url',
    ]);
    if (listed.status === 0) run = startedRun(listed.stdout, since);
  }
  deps.out(`nightly started ${run.url}`);
  for (let waited = 0; ; waited += poll) {
    const viewed = deps.gh(['run', 'view', String(run.id), '--json', 'status,conclusion']);
    const state = viewed.status === 0 ? runState(viewed.stdout) : undefined;
    if (state?.done) {
      const night = nightResult(
        state.conclusion,
        state.conclusion === 'success' ? deps.night(run.id) : undefined,
      );
      if (night.note) deps.err(`nightly: ${night.note}`);
      deps.out(`nightly ${night.word} ${run.url}`);
      return night.code;
    }
    if (waited >= most) {
      deps.out(`nightly unfinished ${run.url}`);
      return 1;
    }
    await deps.sleep(poll);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  process.exitCode = await main(process.argv.slice(2), process.env, {
    gh: (args) => {
      const result = spawnSync('gh', args, { encoding: 'utf8' });
      if (result.status !== 0) process.stderr.write(result.stderr);
      return { status: result.status ?? 1, stdout: result.stdout };
    },
    night: (run) => {
      const dir = mkdtempSync(path.join(tmpdir(), 'night-'));
      try {
        const got = spawnSync(
          'gh',
          ['run', 'download', String(run), '--name', 'night', '--dir', dir],
          {
            encoding: 'utf8',
          },
        );
        if (got.status !== 0) {
          process.stderr.write(got.stderr);
          return undefined;
        }
        return readFileSync(path.join(dir, 'night.json'), 'utf8');
      } catch {
        return undefined;
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
    now: () => Date.now(),
    sleep: (seconds) => sleep(seconds * 1000),
    out: (line) => console.log(line),
    err: (line) => console.error(line),
  });
