import { existsSync } from 'node:fs';
import { appendFile, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { last, parseOptions } from '../args';
import { CheckResult, resultFile } from '../checks/decide';
import { RunJobs } from '../ci/decide';
import { ghJson, ghRun } from '../client/gh';
import { jsonOf } from '../client/json';
import { parseEnvironment } from '../environment';
import { CheckError, type Command, type Io, type Result, UsageError } from '../exit';
import {
  afterLane,
  annotationOf,
  baselineAtOf,
  failedSteps,
  type Issue,
  lateFindings,
  Lane,
  laneOf,
  NightVerdict,
  rowsOf,
  stagingLane,
  summaryOf,
  verdictOf,
} from '../night/decide';
import { applyBurnIn } from '../night/burn-in';
import { openFindings } from '../night/findings';
import { secretsOf } from '../redact';
import { connector } from './context';
import { burnInOf, findingsConfig, needed, type NightDeps, told, write } from './night-lane';
import { properties } from './night-properties';
import { siteReads } from './staging-checks';
import { DEPLOYED_TO_STAGING, NIGHT_BRANCH } from '../night/branches';

export type { NightDeps } from './night-lane';

const USAGE = `night.sh <staging|lane|after|properties|summary> ...

The three results of the nightly (.github/workflows/nightly.yml): pass, fail and not counted. A lane is not counted
when the night could not judge it, and names the cause: another deploy came first or staging's data was edited
(exit 6 of staging-checks.sh), staging runs a commit that is not main's head, the edge answered for an origin that
gave no answer (Cloudflare's 520 to 527 and 530), or a page never answered. A not counted lane is no pass and is
never run again; whatever the app produces itself still fails.
  staging --out FILE
      What staging runs tonight (/api/health/live) against main's head (gh api; GH_TOKEN, GITHUB_REPOSITORY):
      promote deploys main to staging, and develop never. At most NIGHT_STAGING_TRIES (6) times,
      NIGHT_STAGING_SLEEP (10) seconds apart. Writes the lane to FILE and commit=, release= and counted= to
      GITHUB_OUTPUT (stdout without it).
  lane <name> --check CHECK --dir DIR --out FILE
      The lane of one staging-checks.sh run, from DIR/<CHECK>.result.json and DIR/<CHECK>.log. Writes it to FILE
      and result= to GITHUB_OUTPUT.
  after <name> --lanes DIR --out FILE
      The lane of a job that reads what the lanes in DIR (*.json, at any depth) measured: not counted when one of
      them was, and then written to FILE. Writes result= to GITHUB_OUTPUT.
  properties --exit CODE --summary FILE --reports DIR --homes DIR --out FILE
      The lane of the random-seed property search, a finder and no gate. CODE is what
      \`pnpm -r --no-bail --report-summary test\` ended with, FILE its pnpm-exec-summary.json, and DIR the
      vitest JSON report each package wrote (PROPERTY_REPORTS). A test that failed with a fast-check
      counterexample is a finding: on develop it opens the issue "[property] <package>: <test>", or comments on
      the open one with that title, with the seed, the path, the shrunk counterexample, the commit and the run;
      strings of --homes (data/homes) that are no id are left out of it. The lane then reads "found N" and its
      job stays green. Anything else that failed fails the lane as before: a timeout, a test without a
      counterexample, a file that did not load, a package without a report, an issue that could not be
      written. On another branch a finding opens no issue and fails the lane. Writes the lane to FILE.
  summary --lanes DIR --record FILE [--previous FILE]
      The night's one result, from every job of the run (gh api; RUN_ID, GITHUB_REPOSITORY, GITHUB_REF_NAME) and
      the lanes in DIR: a table of lane, result, cause and issue (an open issue titled "[nightly] <lane>: …", the
      lane without its shard; for a not counted lane on staging also "[env] staging: …"). A lane is judged by
      the result it kept, and a job that is not green fails: with the lane's cause when its check failed, as a
      "harness failure" when its check passed and a step after it failed, and otherwise by its conclusion, each
      naming the step that failed. A green job is not counted when its lane says so. The night fails on any failed lane, and on
      not counted lanes when the night before (--previous, the FILE that night recorded) had some too. A lane
      that "found N" passes; on develop the night also fails on an open "[property] …" issue older than limitDays
      of scripts/night-findings.json. A check listed in scripts/night-burn-in.json is in burn-in: its row reads
      "burn-in (n/5)", counted from the night before's FILE, and a lane that failed on such checks only reads
      "reported" and fails no night. After 5 counted nights on develop in a row without failing it gates. Writes the
      result to FILE (the artifact \`night\`, which the next night reads), and the table to
      GITHUB_STEP_SUMMARY (stdout without it).
Exit 0 on pass and on not counted (with a warning), 1 on fail or when it could not run, 2 on usage errors.`;

export function processNightDeps(): NightDeps {
  const connect = connector();
  return {
    env: process.env,
    gh: ghRun,
    live: () => siteReads(connect, parseEnvironment('staging', ['staging'])).live(),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    now: () => new Date(),
  };
}

async function readText(file: string): Promise<string> {
  return existsSync(file) ? readFile(file, 'utf8') : '';
}

async function lanesIn(dir: string): Promise<Lane[]> {
  if (!existsSync(dir)) return [];
  const found: Lane[] = [];
  const walk = async (at: string) => {
    for (const entry of await readdir(at, { withFileTypes: true })) {
      const full = path.join(at, entry.name);
      if (entry.isDirectory()) await walk(full);
      else if (entry.name.endsWith('.json')) {
        const lane = jsonOf(Lane, await readFile(full, 'utf8'));
        if (lane) found.push(lane);
      }
    }
  };
  await walk(dir);
  return found;
}

async function staging(run: NightDeps, args: readonly string[], io: Io): Promise<Result> {
  const options = parseOptions(args, { out: 'value' });
  if (options.positionals.length) throw new UsageError(`unexpected '${options.positionals[0]}'`);
  const out = needed(options, 'out');
  const head = await run.gh([
    'api',
    `repos/${run.env.GITHUB_REPOSITORY ?? ''}/commits/${DEPLOYED_TO_STAGING}`,
    '--jq',
    '.sha',
  ]);
  if (!head.ok) throw new CheckError(`main's head could not be read: ${head.message}`);
  const main = head.stdout.trim();
  if (!/^[0-9a-f]{40}$/.test(main))
    throw new CheckError(`main's head is no commit: '${main.slice(0, 60)}'`);
  const tries = Number(run.env.NIGHT_STAGING_TRIES || 6);
  const pause = Number(run.env.NIGHT_STAGING_SLEEP || 10);
  let live = await run.live();
  for (let attempt = 1; !live && attempt < tries; attempt++) {
    await run.sleep(pause * 1000);
    live = await run.live();
  }
  const lane = stagingLane(live, main, `${tries} tries over ${(tries - 1) * pause} s`);
  await write(
    run.env.GITHUB_OUTPUT,
    `commit=${live?.commit ?? ''}\nrelease=${live?.release ?? ''}\ncounted=${lane.result === 'pass'}\n`,
    io,
  );
  if (lane.result === 'pass' && run.env.GITHUB_STEP_SUMMARY)
    await appendFile(
      run.env.GITHUB_STEP_SUMMARY,
      `### The night checks staging at \`${main}\` (release ${live?.release ?? ''}), main's head\n`,
    );
  return told(run, lane, out, io);
}

async function lane(run: NightDeps, args: readonly string[], io: Io): Promise<Result> {
  const options = parseOptions(args, { check: 'value', dir: 'value', out: 'value' });
  const [name, ...rest] = options.positionals;
  if (!name || rest.length) throw new UsageError('one lane name is needed');
  const check = needed(options, 'check');
  const dir = needed(options, 'dir');
  const result = jsonOf(CheckResult, await readText(resultFile(dir, check)));
  const log = await readText(path.join(dir, `${check}.log`));
  return told(run, laneOf(name, result, log, secretsOf(run.env)), needed(options, 'out'), io);
}

async function after(run: NightDeps, args: readonly string[], io: Io): Promise<Result> {
  const options = parseOptions(args, { lanes: 'value', out: 'value' });
  const [name, ...rest] = options.positionals;
  if (!name || rest.length) throw new UsageError('one lane name is needed');
  const out = needed(options, 'out');
  const open = afterLane(name, await lanesIn(needed(options, 'lanes')));
  if (open) return told(run, open, out, io);
  await write(run.env.GITHUB_OUTPUT, 'result=pass\n', io);
  return 'ok';
}

const Issues = z.array(
  z.object({
    number: z.number(),
    title: z.string(),
    url: z.string(),
    createdAt: z.string().optional(),
  }),
);

async function openIssues(run: NightDeps, repo: string): Promise<Issue[] | null> {
  const args = ['issue', 'list', '--repo', repo, '--state', 'open', '--limit', '200'];
  try {
    const listed = await ghJson(run.gh, [...args, '--json', 'number,title,url,createdAt'], Issues);
    return listed.ok ? listed.value : null;
  } catch {
    return null;
  }
}

async function summary(run: NightDeps, args: readonly string[], io: Io): Promise<Result> {
  const options = parseOptions(args, { lanes: 'value', record: 'value', previous: 'value' });
  if (options.positionals.length) throw new UsageError(`unexpected '${options.positionals[0]}'`);
  const record = needed(options, 'record');
  const lanes = await lanesIn(needed(options, 'lanes'));
  const repo = run.env.GITHUB_REPOSITORY ?? '';
  const id = run.env.RUN_ID ?? '';
  const branch = run.env.GITHUB_REF_NAME ?? '';
  const own = run.env.NIGHT_JOB || 'night';
  const listed = await ghJson(
    run.gh,
    ['api', `repos/${repo}/actions/runs/${id}/jobs?filter=latest&per_page=100`],
    RunJobs,
  );
  const jobs = listed.ok
    ? listed.value.jobs
        .filter(({ name }) => name !== own)
        .map(({ name, conclusion, html_url: url, steps }) => ({
          name,
          conclusion,
          url,
          failed: failedSteps(steps, conclusion),
        }))
    : [];
  const issues = await openIssues(run, repo);
  const judgedRows = rowsOf(jobs, lanes, branch, issues);
  const { limitDays } = await findingsConfig(run);
  const findings = issues && openFindings(issues, run.now(), limitDays);
  const aged = branch === NIGHT_BRANCH;
  const previousFile = last(options, 'previous');
  const previous = previousFile ? jsonOf(NightVerdict, await readText(previousFile)) : null;
  const burnIn = await burnInOf(run);
  const counted = listed.ok && aged && !judgedRows.some(({ result }) => result === 'not-counted');
  const { rows, standings } = applyBurnIn(
    judgedRows,
    burnIn,
    previous?.burnIn ?? [],
    counted,
    (row, checks) => ({ ...row, result: 'reported' as const, checks: [...checks] }),
  );
  const judged = listed.ok
    ? verdictOf(rows, previous, aged && findings ? lateFindings(findings, limitDays) : '')
    : {
        result: 'fail' as const,
        reason: `The jobs of run ${id} could not be listed: ${listed.message}.`,
        notCounted: false,
      };
  const night: NightVerdict = {
    night: run.now().toISOString(),
    run: id,
    branch,
    ...judged,
    rows,
    ...(aged && { findings }),
    ...(standings.length > 0 && { burnIn: standings }),
    ...(burnIn.refused.length > 0 && { refused: [...burnIn.refused] }),
    baselineAt: baselineAtOf(lanes),
  };
  await writeFile(record, `${JSON.stringify(night, null, 2)}\n`);
  const text = summaryOf(night, previous);
  await write(run.env.GITHUB_STEP_SUMMARY, text, io);
  if (run.env.GITHUB_STEP_SUMMARY) io.out(text);
  io.out(`${annotationOf(night)}\n`);
  return night.result === 'fail' ? 'error' : 'ok';
}

const COMMANDS = new Map<
  string,
  (run: NightDeps, args: readonly string[], io: Io) => Promise<Result>
>([
  ['staging', staging],
  ['lane', lane],
  ['after', after],
  ['properties', properties],
  ['summary', summary],
]);

export function night(deps: () => NightDeps = processNightDeps): Command {
  return {
    name: 'night.sh',
    usage: USAGE,
    async main(args, io) {
      const [name = '', ...rest] = args;
      const command = COMMANDS.get(name);
      if (!command) throw new UsageError(`unknown command '${name}'`);
      return command(deps(), rest, io);
    },
  };
}
