import { z } from 'zod';
import type { CheckResult } from '../checks/decide';
import { failLines } from '../ci/failed';
import { laneKey, Standing, standingWord } from './burn-in';
import { OpenFinding } from './findings';
import { DEPLOYED_TO_STAGING, NIGHT_BRANCH } from './branches';

export { laneKey };

export const Lane = z.object({
  lane: z.string(),
  result: z.enum(['pass', 'fail', 'not-counted', 'found']),
  cause: z.string(),
  found: z.number().optional(),
  issue: z.string().optional(),
  parts: z.array(z.string()).optional(),
  commit: z.string().optional(),
});
export type Lane = z.infer<typeof Lane>;

export const Row = z.object({
  lane: z.string(),
  result: z.enum(['pass', 'fail', 'not-counted', 'not-run', 'found', 'reported']),
  cause: z.string(),
  url: z.string().nullable(),
  issue: z.string(),
  found: z.number().optional(),
  parts: z.array(z.string()).optional(),
  checks: z.array(z.string()).optional(),
  harness: z.boolean().optional(),
});
export type Row = z.infer<typeof Row>;

export const NightVerdict = z.object({
  night: z.string(),
  run: z.string(),
  branch: z.string(),
  result: z.enum(['pass', 'fail', 'not-counted']),
  reason: z.string(),
  notCounted: z.boolean(),
  rows: z.array(Row),
  findings: z.array(OpenFinding).nullable().optional(),
  burnIn: z.array(Standing).optional(),
  refused: z.array(z.string()).optional(),
  baselineAt: z.string().optional(),
});
export type NightVerdict = z.infer<typeof NightVerdict>;

export interface Job {
  readonly name: string;
  readonly conclusion: string | null;
  readonly url: string | null;
  readonly failed?: readonly string[];
}

export interface Step {
  readonly name: string;
  readonly conclusion: string | null;
}

export function failedSteps(steps: readonly Step[] | undefined, conclusion: string | null) {
  const named = (ended: string) =>
    (steps ?? []).filter((step) => step.conclusion === ended).map(({ name }) => name);
  const failed = named('failure');
  return failed.length || conclusion !== 'timed_out' ? failed : named('cancelled');
}

const atStep = (failed: readonly string[] | undefined) => {
  if (!failed?.length) return '';
  return ` at the step${failed.length > 1 ? 's' : ''} ${failed.map((name) => `"${name}"`).join(', ')}`;
};

export interface Issue {
  readonly number: number;
  readonly title: string;
  readonly url: string;
}

export const STAGING = 'staging';
export const STAGING_HEAD = `${STAGING} / ${STAGING}`;

const EDGE_ERROR =
  /(?:the server responded with a status of |^server {2}[^:\n]+: )(52[0-7]|530)\b/m;
const UNANSWERED_DOCUMENT =
  /(?:\bunanswered: (?:[^\n]*, )?|the page never answered: )document ([^\s,]+)/;

export function environmentCause(log: string): string | null {
  const edge = EDGE_ERROR.exec(log);
  if (edge)
    return `the edge answered ${edge[1]}: Cloudflare got no answer from the origin, an error the app did not produce`;
  const document = UNANSWERED_DOCUMENT.exec(log);
  if (document)
    return `the page ${document[1]} never answered: its document was still unanswered when the wait ran out`;
  return null;
}

export function laneOf(
  lane: string,
  check: CheckResult | null,
  log: string,
  secrets: readonly (string | undefined)[],
): Lane {
  if (!check)
    return { lane, result: 'fail', cause: 'the check did not run to its result: see its job' };
  if (check.result !== 'fail') return { lane, result: check.result, cause: check.cause };
  const environment = environmentCause(log);
  if (environment) return { lane, result: 'not-counted', cause: environment };
  const parts = check.parts?.length ? check.parts : undefined;
  return {
    lane,
    result: 'fail',
    cause:
      failLines(log, secrets).lines[0] ??
      (parts ? `it differs ${parts.join(', and ')}: see its job` : 'the check failed: see its job'),
    ...(parts && { parts }),
  };
}

const short = (commit: string) => commit.slice(0, 7);

export function stagingLane(
  live: { commit: string; release: string } | null,
  main: string,
  waited: string,
): Lane {
  if (!live)
    return {
      lane: STAGING,
      result: 'not-counted',
      cause: `staging did not answer which commit it runs (/api/health/live, ${waited})`,
    };
  if (!/^[0-9a-f]{40}$/.test(live.commit))
    return {
      lane: STAGING,
      result: 'fail',
      cause: `staging named no commit: '${live.commit.slice(0, 60)}'`,
    };
  if (live.commit !== main)
    return {
      lane: STAGING,
      result: 'not-counted',
      cause: `staging runs ${short(live.commit)}, not ${DEPLOYED_TO_STAGING}'s head ${short(main)}: a deploy from a branch, or ${DEPLOYED_TO_STAGING}'s own deploy has not rolled out`,
    };
  return { lane: STAGING, result: 'pass', cause: '', commit: live.commit };
}

export function afterLane(lane: string, before: readonly Lane[]): Lane | null {
  const open = before.find(({ result }) => result === 'not-counted');
  return open
    ? { lane, result: 'not-counted', cause: `${open.lane} was not counted (${open.cause})` }
    : null;
}

const inStaging = (name: string) => name === STAGING || name.startsWith(`${STAGING} / `);
const shown = (name: string) =>
  name.startsWith(`${STAGING} / `) ? name.slice(STAGING.length + 3) : name;

type Judgement = Pick<Row, 'result' | 'cause' | 'parts' | 'harness'>;

const judgement = (result: Row['result'], cause: string, parts?: string[]): Judgement => ({
  result,
  cause,
  ...(parts && { parts }),
});

function notGreen(job: Job, lane: Lane | undefined): Judgement {
  const at = atStep(job.failed);
  const unnamed = `${job.conclusion}${at}: see its job`;
  if (!lane) return judgement('fail', unnamed, []);
  if (lane.result === 'not-counted')
    return judgement('fail', `its job failed${at} after its check was not counted (${lane.cause})`);
  if (lane.result === 'fail') return judgement('fail', lane.cause || unnamed, lane.parts ?? []);
  const said = lane.result === 'found' ? `found ${lane.found ?? 0}` : 'passed';
  return {
    ...judgement(
      'fail',
      `harness failure${at}: its check ${said}, and its job failed afterwards. A fault of the nightly's own steps, not of the app`,
    ),
    harness: true,
  };
}

function judged(
  job: Job,
  lane: Lane | undefined,
  branch: string,
  headPassed: boolean,
): Judgement | null {
  const row = judgement;
  switch (job.conclusion) {
    case 'success':
      if (lane?.result === 'not-counted') return row('not-counted', lane.cause);
      if (lane?.result === 'fail') return row('fail', lane.cause, lane.parts ?? []);
      if (lane?.result === 'found') return row('found', lane.cause);
      return row('pass', '');
    case 'skipped':
      if (job.name === STAGING && branch !== NIGHT_BRANCH)
        return row(
          'not-run',
          `dispatched on ${branch}: the lanes on staging run on ${NIGHT_BRANCH} only, and judge ${DEPLOYED_TO_STAGING}'s deployment, so a branch runs the code lanes only`,
        );
      if (inStaging(job.name) && job.name !== STAGING_HEAD && !headPassed) return null;
      return row('fail', 'skipped: it did not run');
    case null:
      return row('fail', 'it did not finish');
    case 'cancelled':
      return row('fail', 'cancelled');
    default:
      return notGreen(job, lane);
  }
}

export function issueOf(
  lane: string,
  result: Row['result'],
  staging: boolean,
  issues: readonly Issue[] | null,
): string {
  if (result === 'pass' || result === 'not-run' || result === 'found') return '';
  if (!issues) return 'the issues could not be listed';
  const starts = (prefix: string) =>
    issues.find(({ title }) => title.toLowerCase().startsWith(prefix.toLowerCase()));
  const found =
    starts(`[nightly] ${laneKey(lane)}:`) ??
    (staging && result === 'not-counted' ? starts('[env] staging:') : undefined);
  if (found) return `[#${found.number}](${found.url})`;
  return result === 'fail' ? 'none: open one' : 'none';
}

export function rowsOf(
  jobs: readonly Job[],
  lanes: readonly Lane[],
  branch: string,
  issues: readonly Issue[] | null,
): Row[] {
  const laneFor = (job: Job) =>
    lanes.find(
      ({ lane, result }) =>
        lane === shown(job.name) && (inStaging(job.name) || result !== 'not-counted'),
    );
  const headJob = jobs.find(({ name }) => name === STAGING_HEAD);
  const headPassed = !headJob || judged(headJob, laneFor(headJob), branch, true)?.result === 'pass';
  return jobs.flatMap((job) => {
    const found = judged(job, laneFor(job), branch, headPassed);
    if (!found) return [];
    const lane = shown(job.name);
    const given = laneFor(job);
    if (found.result === 'found')
      return [
        { lane, ...found, url: job.url, issue: given?.issue ?? '', found: given?.found ?? 0 },
      ];
    return [
      {
        lane,
        ...found,
        url: job.url,
        issue: issueOf(lane, found.result, inStaging(job.name), issues),
      },
    ];
  });
}

const count = (rows: readonly Row[], noun: string) =>
  `${rows.length} ${noun}${rows.length === 1 ? '' : 's'} (${rows.map(({ lane }) => lane).join(', ')})`;

export function lateFindings(findings: readonly OpenFinding[], limitDays: number): string {
  const late = findings.filter(({ stale }) => stale);
  if (!late.length) return '';
  const named = late
    .map(({ number, days }) => `#${number}, ${days < 0 ? 'of no known age' : `${days} days`}`)
    .join('; ');
  return `${late.length} finding${late.length === 1 ? '' : 's'} of the property search (${named}) stayed open for more than ${limitDays} days: a finding past its limit fails the night. Fix it before new work: add its counterexample as an examples entry and close its issue (docs/testing.md).`;
}

export function verdictOf(
  rows: readonly Row[],
  previous: NightVerdict | null,
  late = '',
): Pick<NightVerdict, 'result' | 'reason' | 'notCounted'> {
  const failed = rows.filter(({ result }) => result === 'fail');
  const open = rows.filter(({ result }) => result === 'not-counted');
  const notCounted = open.length > 0;
  if (!rows.length) return { result: 'fail', reason: 'The night has no lane to read.', notCounted };
  if (failed.length) {
    const harness = failed.filter((row) => row.harness);
    const own = harness.length
      ? ` ${count(harness, 'lane')} failed in the nightly's own steps after its check passed: a harness failure, which says nothing against the app and is fixed like any shared CI failure.`
      : '';
    return {
      result: 'fail',
      reason: `${count(failed, 'lane')} failed.${own} Fix it before new work (docs/ci.md).${late && ` ${late}`}`,
      notCounted,
    };
  }
  if (late) return { result: 'fail', reason: late, notCounted };
  if (notCounted && previous?.notCounted)
    return {
      result: 'fail',
      reason: `${count(open, 'lane')} could not be judged, and the night before (run ${previous.run}) had lanes not counted too: a second not counted night in a row fails. The environment gets its own issue, and comes before new work.`,
      notCounted,
    };
  if (notCounted)
    return {
      result: 'not-counted',
      reason: `${count(open, 'lane')} could not be judged tonight, each for the cause it names: this says nothing about the app, and is no pass. Nothing is run again; the next night judges, and a second not counted night in a row fails.`,
      notCounted,
    };
  const unrun = rows.filter(({ result }) => result === 'not-run');
  const reported = rows.filter(({ result }) => result === 'reported');
  const found = rows.reduce((sum, row) => sum + (row.result === 'found' ? (row.found ?? 0) : 0), 0);
  const every = reported.length ? 'No lane failed the night' : 'Every lane passed';
  const passed = [
    unrun.length
      ? `${every.replace('lane', 'lane that ran')}; ${count(unrun, 'lane')} did not run.`
      : `${every}.`,
    ...(reported.length
      ? [
          `${count(reported, 'lane')} failed on a check in burn-in only: that is reported and fails no night, and is still looked into (docs/ci.md § Burn-in).`,
        ]
      : []),
    ...(found
      ? [
          `The property search found ${found}: a finding has its issue and fails no night until it stays open past its limit.`,
        ]
      : []),
  ];
  return { result: 'pass', reason: passed.join(' '), notCounted };
}

const WORD: Record<Exclude<Row['result'], 'found'>, string> = {
  pass: 'pass',
  fail: '**FAIL**',
  'not-counted': 'not counted',
  'not-run': 'not run',
  reported: 'reported',
};
const wordOf = (row: Pick<Row, 'result' | 'found'>) =>
  row.result === 'found' ? `found ${row.found ?? 0}` : WORD[row.result];
const HEADING: Record<NightVerdict['result'], string> = {
  pass: 'pass',
  fail: 'FAIL',
  'not-counted': 'NOT COUNTED',
};

const cell = (text: string) => text.replace(/\|/g, '\\|').replace(/\s*\n\s*/g, ' ');

const reportedCause = (row: Row) =>
  row.result === 'reported' && row.checks?.length
    ? `${row.cause} (in burn-in: ${row.checks.join(', ')})`
    : row.cause;

export function tableOf(rows: readonly Row[], burnIn: readonly Standing[] = []): string {
  const lines = rows.map(
    (row) =>
      `| ${row.url ? `[${cell(row.lane)}](${row.url})` : cell(row.lane)} | ${wordOf(row)} | ${cell(reportedCause(row))} | ${row.issue} |\n`,
  );
  const checks = burnIn.map(
    (standing) =>
      `| ${cell(standing.check)} | ${standingWord(standing)} | ${cell(standing.cause)} | ${standing.issue} |\n`,
  );
  return `| Lane | Result | Cause | Issue |\n| --- | --- | --- | --- |\n${lines.join('')}${checks.join('')}`;
}

function refusedOf(refused: readonly string[] | undefined): string {
  if (!refused?.length) return '';
  const lines = refused.map((line) => `- ${cell(line)}\n`);
  return `Entries of the burn-in list that were refused, so that their checks fail as before:\n\n${lines.join('')}\n`;
}

function findingsOf(findings: readonly OpenFinding[] | null | undefined): string {
  if (findings === null)
    return 'The open findings of the property search could not be listed: none was judged for its age tonight.\n\n';
  if (!findings?.length) return '';
  const lines = findings.map(
    ({ number, title, url, days, stale }) =>
      `- [#${number}](${url}) ${cell(title)}: ${days < 0 ? 'of no known age' : `open ${days} day${days === 1 ? '' : 's'}`}${stale ? ', **past its limit**' : ''}\n`,
  );
  return `Open findings of the property search:\n\n${lines.join('')}\n`;
}

export function baselineAtOf(lanes: readonly Lane[]): string | undefined {
  const staging = lanes.find(({ lane }) => lane === STAGING);
  const shot = lanes.some(({ lane }) => lane.startsWith('checks (visual-diff'));
  return shot && staging?.result === 'pass' ? staging.commit : undefined;
}

const baselineLine = (at: string | undefined) =>
  at
    ? `The views on staging were compared with the visual baseline at \`${at}\`, the commit staging runs (${DEPLOYED_TO_STAGING}'s head).\n\n`
    : '';

export function summaryOf(night: NightVerdict, previous: NightVerdict | null): string {
  const before = previous
    ? `The night before on ${night.branch} (run ${previous.run}): ${WORD[previous.result].replace(/\*/g, '')}${previous.notCounted && previous.result !== 'not-counted' ? ', with lanes not counted' : ''}.`
    : `No night before this one on ${night.branch} left a result.`;
  return `### The night on \`${night.branch}\`: ${HEADING[night.result]}\n\n${night.reason}\n\n${tableOf(night.rows, night.burnIn)}\n${refusedOf(night.refused)}${findingsOf(night.findings)}${baselineLine(night.baselineAt)}${before}\n`;
}

export function annotationOf(night: NightVerdict): string {
  const level = { pass: 'notice', fail: 'error', 'not-counted': 'warning' }[night.result];
  return `::${level}::The night on ${night.branch}: ${HEADING[night.result]}. ${night.reason}`;
}

export interface Recorded {
  readonly key: string;
  readonly number: number;
  readonly url: string;
}

export function propertiesLane(
  lane: string,
  recorded: readonly Recorded[],
  failures: readonly string[],
): Lane {
  const found = recorded.length;
  const links = recorded.map(({ number, url }) => `[#${number}](${url})`).join(', ');
  const first = failures[0];
  if (first !== undefined) {
    const more = failures.length > 1 ? `, and ${failures.length - 1} more: see its job` : '';
    const beside = found ? `; beside ${found} found (${links})` : '';
    return { lane, result: 'fail', cause: `${first}${more}${beside}` };
  }
  if (!found) return { lane, result: 'pass', cause: '' };
  return {
    lane,
    result: 'found',
    cause: `a random input broke ${found === 1 ? 'a property' : `${found} properties`}: ${recorded.map(({ key }) => key).join('; ')}`,
    found,
    issue: links,
  };
}
