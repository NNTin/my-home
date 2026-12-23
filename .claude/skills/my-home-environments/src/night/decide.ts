import { z } from 'zod';
import type { CheckResult } from '../checks/decide';
import { failLines } from '../ci/failed';

export const Lane = z.object({
  lane: z.string(),
  result: z.enum(['pass', 'fail', 'not-counted']),
  cause: z.string(),
});
export type Lane = z.infer<typeof Lane>;

export const Row = z.object({
  lane: z.string(),
  result: z.enum(['pass', 'fail', 'not-counted', 'not-run']),
  cause: z.string(),
  url: z.string().nullable(),
  issue: z.string(),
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
});
export type NightVerdict = z.infer<typeof NightVerdict>;

export interface Job {
  readonly name: string;
  readonly conclusion: string | null;
  readonly url: string | null;
}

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
  return {
    lane,
    result: 'fail',
    cause: failLines(log, secrets).lines[0] ?? 'the check failed: see its job',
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
      cause: `staging runs ${short(live.commit)}, not main's head ${short(main)}: a deploy from a branch, or main's own deploy has not rolled out`,
    };
  return { lane: STAGING, result: 'pass', cause: '' };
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

function judged(job: Job, lane: Lane | undefined, branch: string, headPassed: boolean) {
  const row = (result: Row['result'], cause: string) => ({ result, cause });
  switch (job.conclusion) {
    case 'success':
      if (lane?.result === 'not-counted') return row('not-counted', lane.cause);
      if (lane?.result === 'fail') return row('fail', lane.cause);
      return row('pass', '');
    case 'skipped':
      if (job.name === STAGING && branch !== 'main')
        return row(
          'not-run',
          `dispatched on ${branch}: the lanes on staging judge main's deployment, so a branch runs the code lanes only`,
        );
      if (inStaging(job.name) && job.name !== STAGING_HEAD && !headPassed) return null;
      return row('fail', 'skipped: it did not run');
    case null:
      return row('fail', 'it did not finish');
    case 'cancelled':
      return row('fail', 'cancelled');
    default:
      if (lane?.result === 'not-counted')
        return row('fail', `its job failed after its check was not counted (${lane.cause})`);
      return row('fail', lane?.cause || `${job.conclusion}: see its job`);
  }
}

export function laneKey(lane: string): string {
  const inner = /^checks \((.+)\)$/.exec(lane)?.[1] ?? lane;
  return inner.replace(/ \d+\/\d+$/, '');
}

export function issueOf(
  lane: string,
  result: Row['result'],
  staging: boolean,
  issues: readonly Issue[] | null,
): string {
  if (result === 'pass' || result === 'not-run') return '';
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
    inStaging(job.name) ? lanes.find(({ lane }) => lane === shown(job.name)) : undefined;
  const headJob = jobs.find(({ name }) => name === STAGING_HEAD);
  const headPassed = !headJob || judged(headJob, laneFor(headJob), branch, true)?.result === 'pass';
  return jobs.flatMap((job) => {
    const found = judged(job, laneFor(job), branch, headPassed);
    if (!found) return [];
    const lane = shown(job.name);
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

export function verdictOf(
  rows: readonly Row[],
  previous: NightVerdict | null,
): Pick<NightVerdict, 'result' | 'reason' | 'notCounted'> {
  const failed = rows.filter(({ result }) => result === 'fail');
  const open = rows.filter(({ result }) => result === 'not-counted');
  const notCounted = open.length > 0;
  if (!rows.length) return { result: 'fail', reason: 'The night has no lane to read.', notCounted };
  if (failed.length)
    return {
      result: 'fail',
      reason: `${count(failed, 'lane')} failed. Fix it before new work (docs/ci.md).`,
      notCounted,
    };
  if (notCounted && previous?.notCounted)
    return {
      result: 'fail',
      reason: `${count(open, 'lane')} could not be judged, and the night before (run ${previous.run}) had lanes not counted too: a second not counted night in a row fails. The environment gets its own issue, and comes before new work.`,
      notCounted,
    };
  if (notCounted)
    return {
      result: 'not-counted',
      reason: `${count(open, 'lane')} could not be judged tonight, each for the cause it names: this says nothing about main, and is no pass. Nothing is run again; the next night judges, and a second not counted night in a row fails.`,
      notCounted,
    };
  const unrun = rows.filter(({ result }) => result === 'not-run');
  return {
    result: 'pass',
    reason: unrun.length
      ? `Every lane that ran passed; ${count(unrun, 'lane')} did not run.`
      : 'Every lane passed.',
    notCounted,
  };
}

const WORD: Record<Row['result'], string> = {
  pass: 'pass',
  fail: '**FAIL**',
  'not-counted': 'not counted',
  'not-run': 'not run',
};
const HEADING: Record<NightVerdict['result'], string> = {
  pass: 'pass',
  fail: 'FAIL',
  'not-counted': 'NOT COUNTED',
};

const cell = (text: string) => text.replace(/\|/g, '\\|').replace(/\s*\n\s*/g, ' ');

export function tableOf(rows: readonly Row[]): string {
  const lines = rows.map(
    (row) =>
      `| ${row.url ? `[${cell(row.lane)}](${row.url})` : cell(row.lane)} | ${WORD[row.result]} | ${cell(row.cause)} | ${row.issue} |\n`,
  );
  return `| Lane | Result | Cause | Issue |\n| --- | --- | --- | --- |\n${lines.join('')}`;
}

export function summaryOf(night: NightVerdict, previous: NightVerdict | null): string {
  const before = previous
    ? `The night before on main (run ${previous.run}): ${WORD[previous.result].replace(/\*/g, '')}${previous.notCounted && previous.result !== 'not-counted' ? ', with lanes not counted' : ''}.`
    : 'No night before this one on main left a result.';
  return `### The night on \`${night.branch}\`: ${HEADING[night.result]}\n\n${night.reason}\n\n${tableOf(night.rows)}\n${before}\n`;
}

export function annotationOf(night: NightVerdict): string {
  const level = { pass: 'notice', fail: 'error', 'not-counted': 'warning' }[night.result];
  return `::${level}::The night on ${night.branch}: ${HEADING[night.result]}. ${night.reason}`;
}
