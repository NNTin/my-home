import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { appendFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { HomeSeed, LiveResponse } from '@my-home/shared';
import { last, parseOptions } from '../args';
import { type SpawnToFile, spawnToFile } from '../client/tool';
import {
  anotherDeploy,
  unanswered,
  type Check,
  type CheckResult,
  checkOf,
  compareFails,
  type Counted,
  dataEdited,
  edgeLocationOf,
  pageText,
  servedBy,
  prefixTimes,
  resultFile,
  runs,
  type Seen,
  shardOf,
  stepOf,
  summaryOf,
} from '../checks/decide';
import { parseEnvironment, type Site } from '../environment';
import { CheckError, type Command, type Io, UsageError } from '../exit';
import { readDefinitions, touchedPieces } from '../checks/touched';
import { parseAnswer } from '../client/api';
import {
  AGAINST_BASELINE,
  Baseline,
  BASELINE_FILE,
  judgeBaseline,
  SHOT_AGAINST_SHOT,
} from '../visual-diff/baseline';
import { Manifest, VIEWS } from '../visual-diff/views';
import { type Connect, connector } from './context';
import { REPO } from './smoke';

const SECOND_SHOT_JITTER_MS = '300';
import { SCRIPTS } from './screenshot';

const USAGE = `staging-checks.sh <walk|camera|compass|light|mobile|catalog|visual-diff|mcp|mcp-app|live|perf> <commit> [--out DIR] [--shard I/N]

One of the checks CI runs on develop's preview and on staging after a deploy (the \`staging-checks\`
jobs of .github/workflows/environment-checks.yml). All but mcp are browser checks and read-only (live writes only to the api's in-memory feed); mcp uses no browser, and
creates an access key and revokes it, as mcp-app does for its browser. Staging is shared and the latest deploy wins, so the check only
counts when staging ran <commit> (the full sha) before and after it. "Ran" is the api (/api/health/live) and
the page (/commit.txt of the web image) both: the two roll one after the other, and for a while the old page
is served beside the new api. With STAGING_RELEASE set (the chart version the deploy published), "ran" also
means that release (the chart version and its digest), in the api's /api/health/live and the page's /release.txt: a deploy of a commit staging
already ran is a rollout of its own. Before the check the script waits for all of it, at most
STAGING_SETTLE_TRIES (60) times STAGING_SETTLE_SLEEP (5) seconds:
  walk         walk-smoke.sh
  camera       camera-smoke.sh (taking a photo in walk mode on a phone, with a fake camera, and the
               measurement page's check without AR; nothing is stored)
  compass      compass-smoke.sh (Sensors and By hand with mocked sensor events; nothing is stored)
  light        light-smoke.sh (walking through an inner door and out of the apartment, on a phone and a desktop
               screen: the picture's brightness and the light state at every stop)
  mobile       mobile-smoke.sh (phone layout, frame loop and budgets, named views, section, "Save image")
  catalog      catalog-smoke.sh (the catalogue, every piece page in 3D with its dimensions, sections, thumbnails,
               the playground; its screenshots can show photos and stay on the runner)
  mcp          mcp.sh check (no browser, seconds: the edge lets /api/mcp through, initialize, tools/list against
               the contract golden of the commit, get_home, and the access key it made for that is revoked; skipped with a
               warning while the edge still asks for a login there, failed for that with MCP_EDGE=required)
  mcp-app      mcp-app-smoke.sh (the MCP App's viewer in a sandboxed frame that plays the AI client's host, at a
               desktop's and a phone's size: it settles on the kitchen, a room button moves it and tells the
               model, the frame makes no request; it makes an access key and revokes it)
  live         live-smoke.sh (the live pose feed through the edge and the web's API proxy, then two walkers and
               a late viewer in three browsers: markers within 500 ms, no duplicate or lingering one)
  perf         perf-smoke.sh (the counted budgets of scripts/perf-budgets.json, exactly, and the timed values as
               medians, reported only; CI runs its two shards, the desktop and the phone, alone, before the
               other checks start: both at once on develop's preview, one after the other on staging.
               PERF_ONLY=drag runs the drag profile alone, as CI does on staging after a merge)
  visual-diff  visual-diff.sh shoot, twice (the second with each request held back 0-300 ms at random, so loads
               finish in another order), and compare: every view must come out byte-identical both times, and
               its sha256 must equal the baseline's (${BASELINE_FILE}; a view the nightly alone shoots
               is reported). A baseline for another browser is named and not judged, never failed. With
               VISUAL_BASELINE=report (CI on develop) a view unlike its baseline is reported, not failed. With
               VISUAL_BASELINE_FILE the baseline is that file instead, and VISUAL_BASELINE_AT names the commit it
               is from (the nightly: the baseline at the commit staging runs). It counts only
               if the placements, overrides and notes on staging (the seed export) stayed the same meanwhile
--shard I/N runs one shard of light, mobile, catalog, visual-diff or perf (parts.mjs balances them by shard-weights.json; each
part is in exactly one shard), with its own reads of the commit and the data before and after.
CHECK_ENV=preview runs it on a pull request's own cluster (PREVIEW_HOST; docs/deployment.md § The preview of a
pull request) instead of staging: the same checks, the same counting.
The canvas shots and the smoke's screenshot go to DIR (default: a new temp directory), the result and name
of every check to DIR/<check>.names, and the result of the whole (pass, fail or not-counted, with the cause of a
not counted one) to DIR/<check>.result.json, which the nightly reads (night.sh lane); with GITHUB_STEP_SUMMARY
set, the result is appended to it as Markdown.
A check prints its lines as they come, so one that is stopped shows how far it got (visual-diff prints its two
shoots and their comparison at the end).
Exit 0 passed, 1 the check failed or could not run, 2 on usage errors, 6 not counted: staging ran another
commit before or after, or its data was edited during a visual-diff.`;

export interface Reads {
  readonly live: () => Promise<{ commit: string; release: string } | null>;
  readonly page: (file: string) => Promise<string>;
  readonly dataMark: () => Promise<string>;
  readonly edgeLocation: () => Promise<string>;
}

export function siteReads(connect: Connect, site: Site): Reads {
  const api = connect(site);
  const agent = connect(site, { 'X-My-Home-Actor': 'agent' });
  return {
    live: async () => {
      try {
        const live = await api.get(LiveResponse, '/api/health/live');
        return { commit: live.value.commit ?? '', release: live.value.release ?? '' };
      } catch {
        return null;
      }
    },
    page: async (file) => {
      try {
        return pageText((await api.send('GET', file)).body);
      } catch {
        return '';
      }
    },
    edgeLocation: async () => {
      try {
        return edgeLocationOf((await api.send('GET', '/cdn-cgi/trace')).body);
      } catch {
        return '';
      }
    },
    dataMark: async () => {
      const home = await agent.defaultHome();
      const seed = await agent.get(HomeSeed, `/api/homes/${home}/seed`);
      return createHash('sha256').update(seed.text).digest('hex');
    },
  };
}

export interface ChecksDeps {
  readonly reads: (site: Site) => Reads;
  readonly spawnToFile: SpawnToFile;
  readonly scripts: string;
  readonly baseline: string;
  readonly env: NodeJS.ProcessEnv;
  readonly sleep: (ms: number) => Promise<void>;
  readonly clock: () => number;
}

export function processChecksDeps(): ChecksDeps {
  const connect = connector();
  return {
    reads: (site) => siteReads(connect, site),
    spawnToFile,
    scripts: process.env.STAGING_CHECKS_SCRIPTS || SCRIPTS,
    baseline: path.join(REPO, BASELINE_FILE),
    env: process.env,
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    clock: () => performance.now(),
  };
}

class NotCounted extends Error {}

const PASSED = { result: 'pass', exit: 'ok' } as const;
const FAILED = { result: 'fail', exit: 'error' } as const;

async function readText(file: string): Promise<string> {
  return existsSync(file) ? readFile(file, 'utf8') : '';
}

export function stagingChecks(deps: () => ChecksDeps = processChecksDeps): Command {
  return {
    name: 'staging-checks.sh',
    usage: USAGE,
    async main(args, io) {
      const run = deps();
      const [checkArg, commitArg, ...rest] = args;
      const check = checkOf(checkArg);
      const commit = commitArg ?? '';
      const options = parseOptions(rest, { out: 'value', shard: 'value' });
      if (options.positionals.length || !commit)
        throw new UsageError('a check and a commit are needed');
      const shard = shardOf(check, last(options, 'shard'));
      const site = parseEnvironment(
        run.env.CHECK_ENV || 'staging',
        ['staging', 'preview'],
        run.env,
      );
      const out = path.resolve(
        last(options, 'out') ?? (await mkdtemp(path.join(tmpdir(), 'staging-checks-'))),
      );
      await mkdir(out, { recursive: true });
      const at: Counted = {
        name: `${check}${shard ? ` ${shard}` : ''}`,
        where: site.env,
        commit,
        release: run.env.STAGING_RELEASE ?? '',
      };
      const summary = async (text: string) => {
        if (run.env.GITHUB_STEP_SUMMARY) await appendFile(run.env.GITHUB_STEP_SUMMARY, text);
      };
      const reads = run.reads(site);
      const record = (result: CheckResult) =>
        writeFile(resultFile(out, check), `${JSON.stringify(result)}\n`);
      const tries = Number(run.env.STAGING_SETTLE_TRIES || 60);
      const pause = Number(run.env.STAGING_SETTLE_SLEEP || 5) * 1000;

      const sameCommit = async (when: 'before' | 'after') => {
        let seen: Seen = { commit: '', page: '', apiRelease: '', pageRelease: '' };
        let unread = false;
        for (let attempt = 1; attempt <= tries; attempt++) {
          const live = await reads.live();
          const page = await reads.page('/commit.txt');
          const pageRelease = at.release ? await reads.page('/release.txt') : '';
          seen = { commit: live?.commit ?? '', page, apiRelease: live?.release ?? '', pageRelease };
          if (runs(seen, commit, at.release)) return;
          unread = live === null || !page || (Boolean(at.release) && !pageRelease);
          if (when === 'after' && !unread) break;
          if (attempt < tries) await run.sleep(pause);
        }
        const told = unread ? unanswered(at, seen, when) : anotherDeploy(at, seen, when);
        await summary(told.summary);
        io.err(`staging-checks.sh: ${told.warning}\n`);
        throw new NotCounted(told.cause);
      };

      try {
        await sameCommit('before');
        const location = await reads.edgeLocation();
        io.out(servedBy(site.env, location));
        let mark = '';
        if (check === 'visual-diff') {
          mark = await reads.dataMark().catch((error: unknown) => {
            throw new CheckError(
              `could not read the seed of ${site.env}: ${error instanceof Error ? error.message : String(error)}`,
            );
          });
        }
        const log = path.join(out, `${check}.log`);
        await writeFile(log, '');
        const names = path.join(out, `${check}.names`);
        await writeFile(names, '');
        const env = {
          ...run.env,
          CHECK_NAMES: names,
          SITE_EDGE_LOCATION: location || 'not known',
        };
        const started = run.clock();
        let status = 0;
        let compare: string | null = null;
        let named: { parts?: string[] } = {};
        if (check === 'visual-diff') {
          ({ status, compare, named } = await visualDiffTwice(run, env, site.env, out, shard, log));
        } else {
          status = await smokeAsItComes(run, check, { where: site.env, out, shard, log }, env, io);
        }
        const took = `time  ${check}${shard ? `/${shard}` : ''} ${((run.clock() - started) / 1000).toFixed(1)} s\n`;
        await appendFile(log, took);
        const text = await readText(log);
        io.out(check === 'visual-diff' ? text : took);
        await sameCommit('after');
        if (mark) {
          const now = await reads.dataMark().catch(() => '');
          if (now !== mark) {
            const told = dataEdited(at);
            await summary(told.summary);
            io.err(`staging-checks.sh: ${told.warning}\n`);
            throw new NotCounted(told.cause);
          }
        }
        const ended = status === 0 ? PASSED : FAILED;
        await summary(summaryOf({ at, passed: ended.result === 'pass', log: text, compare }));
        await record({ result: ended.result, cause: '', ...named });
        return ended.exit;
      } catch (error) {
        if (!(error instanceof NotCounted)) throw error;
        await record({ result: 'not-counted', cause: error.message });
        return 'rejected';
      }
    },
  };
}

async function smokeAsItComes(
  run: ChecksDeps,
  check: Exclude<Check, 'visual-diff'>,
  at: { where: string; out: string; shard: string; log: string },
  env: NodeJS.ProcessEnv,
  io: Io,
): Promise<number> {
  const step = stepOf(check, at.where, at.out, at.shard, run.env);
  const pieces = check === 'catalog' ? await piecesTouched(run.env, at.log) : {};
  io.out(await readText(at.log));
  return run.spawnToFile(
    path.join(run.scripts, step.script),
    step.args,
    { ...env, ...step.env, ...pieces },
    at.log,
    undefined,
    (said) => io.out(said),
  );
}

async function againstBaseline(file: string, manifest: string, at: string) {
  if (!existsSync(manifest))
    return {
      table: 'Against the baseline: the first shoot wrote no manifest.\n',
      fails: true,
      otherBrowser: false,
    };
  const baseline = parseAnswer(file, await readText(file), Baseline).value;
  const shot = parseAnswer(manifest, await readText(manifest), Manifest).value;
  return judgeBaseline(baseline, shot, VIEWS, at);
}

async function piecesTouched(env: NodeJS.ProcessEnv, log: string): Promise<Record<string, string>> {
  if (!env.CATALOG_CHANGED) return {};
  const files = (await readText(env.CATALOG_CHANGED)).split('\n').filter(Boolean);
  const pieces = touchedPieces(files, readDefinitions(env.CATALOG_REPO || REPO));
  await appendFile(
    log,
    `pieces  of ${files.length} changed file(s), the pull request touched: ${pieces.join(', ') || 'no piece'}\n`,
  );
  return { CATALOG_PIECES: pieces.join(',') };
}

async function visualDiffTwice(
  run: ChecksDeps,
  env: NodeJS.ProcessEnv,
  where: string,
  out: string,
  shard: string,
  log: string,
): Promise<{ status: number; compare: string | null; named: { parts?: string[] } }> {
  const script = path.join(run.scripts, 'visual-diff.sh');
  const shardArgs = shard ? ['--shard', shard] : [];
  const work = await mkdtemp(path.join(tmpdir(), 'staging-checks-'));
  try {
    for (const shoot of ['first', 'second']) {
      const part = path.join(work, shoot);
      const code = await run.spawnToFile(
        script,
        [where, 'shoot', '--out', path.join(out, shoot), ...shardArgs],
        shoot === 'second' ? { ...env, SCREENSHOT_JITTER_MS: SECOND_SHOT_JITTER_MS } : env,
        part,
      );
      await appendFile(log, prefixTimes(await readText(part), shoot));
      if (code !== 0) return { status: code, compare: null, named: {} };
    }
    const table = path.join(work, 'compare');
    await run.spawnToFile(
      script,
      ['compare', path.join(out, 'first'), path.join(out, 'second')],
      env,
      table,
      log,
    );
    const shots = await readText(table);
    const judged = await againstBaseline(
      env.VISUAL_BASELINE_FILE || run.baseline,
      path.join(out, 'first', 'manifest.json'),
      env.VISUAL_BASELINE_AT ?? '',
    );
    const compare = shots.length ? `${shots}\n${judged.table}` : '';
    await writeFile(path.join(out, 'compare.md'), compare);
    await appendFile(log, compare);
    if (judged.otherBrowser)
      await appendFile(
        log,
        '::warning::visual-diff: the baseline is for another browser, update it\n',
      );
    const reportOnly = env.VISUAL_BASELINE === 'report';
    if (judged.fails && reportOnly)
      await appendFile(
        log,
        'visual-diff: against the baseline, reported only (VISUAL_BASELINE=report): on develop the job visual-baseline opens the pull request that sets it\n',
      );
    const parts = [
      ...(compareFails(shots) ? [SHOT_AGAINST_SHOT] : []),
      ...(judged.fails && !reportOnly ? [AGAINST_BASELINE] : []),
    ];
    return {
      status: parts.length ? 1 : 0,
      compare: compare.length ? compare : null,
      named: parts.length ? { parts } : {},
    };
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}
