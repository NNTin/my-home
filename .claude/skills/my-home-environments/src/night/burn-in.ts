import { z } from 'zod';
import { NIGHT_BRANCH } from './branches';

export const BURN_IN_FILE = 'night-burn-in.json';

const DAY = /^\d{4}-\d\d-\d\d$/;
const ISSUE = /^https:\/\/github\.com\/[^/\s]+\/[^/\s]+\/issues\/(\d+)$/;

export const BurnInEntry = z
  .strictObject({
    check: z.string().min(1),
    lane: z.string().min(1),
    part: z.string().min(1).optional(),
    why: z.enum(['new', 'rewritten', 'own-bug']),
    entered: z.string().regex(DAY, 'entered is a day, YYYY-MM-DD'),
    by: z.string().min(1),
    cause: z.string().min(1).optional(),
    issue: z.string().regex(ISSUE, 'issue is the address of a GitHub issue').optional(),
    fixed: z.string().min(1).optional(),
  })
  .superRefine((entry, context) => {
    const own = entry.why === 'own-bug';
    if (own && !(entry.cause && entry.issue))
      context.addIssue({
        code: 'custom',
        message: 'a check back in burn-in for its own bug needs a cause and an issue',
      });
    if (!own && entry.fixed)
      context.addIssue({ code: 'custom', message: 'fixed belongs to an own-bug entry' });
  });
export type BurnInEntry = z.infer<typeof BurnInEntry>;

const BurnInFile = z.object({
  nights: z.number().int().positive(),
  checks: z.array(z.unknown()),
});

export interface BurnInConfig {
  readonly nights: number;
  readonly entries: readonly BurnInEntry[];
  readonly refused: readonly string[];
}

export const NO_BURN_IN: BurnInConfig = { nights: 5, entries: [], refused: [] };

const named = (value: unknown, at: number) =>
  typeof value === 'object' && value !== null && 'check' in value && typeof value.check === 'string'
    ? `'${value.check}'`
    : `entry ${at + 1}`;

export function burnInConfig(value: unknown): BurnInConfig | null {
  const file = BurnInFile.safeParse(value);
  if (!file.success) return null;
  const entries: BurnInEntry[] = [];
  const refused: string[] = [];
  file.data.checks.forEach((one, at) => {
    const entry = BurnInEntry.safeParse(one);
    if (!entry.success)
      refused.push(
        `${named(one, at)}: ${entry.error.issues.map(({ message }) => message).join('; ')}`,
      );
    else if (entries.some(({ check }) => check === entry.data.check))
      refused.push(`'${entry.data.check}': named twice`);
    else entries.push(entry.data);
  });
  return { nights: file.data.nights, entries, refused };
}

export const BurnInState = z.object({
  check: z.string(),
  epoch: z.string(),
  nights: z.number().int().nonnegative(),
  gates: z.boolean(),
});
export type BurnInState = z.infer<typeof BurnInState>;

export const Standing = BurnInState.extend({
  of: z.number().int().positive(),
  tonight: z.enum(['clean', 'reported', 'not-judged', 'waiting', 'gates']),
  cause: z.string(),
  issue: z.string(),
});
export type Standing = z.infer<typeof Standing>;

export type Outcome = 'clean' | 'alarm' | 'not-judged';

export interface Judged {
  readonly lane: string;
  readonly result: string;
  readonly parts?: readonly string[] | undefined;
}

export function laneKey(lane: string): string {
  const inner = /^checks \((.+)\)$/.exec(lane)?.[1] ?? lane;
  return inner.replace(/ \d+\/\d+$/, '');
}

export function epochOf(entry: BurnInEntry): string {
  const entered = `${entry.why} ${entry.entered}`;
  return entry.fixed ? `${entered}, fixed by ${entry.fixed}` : entered;
}

const waits = (entry: BurnInEntry) => entry.why === 'own-bug' && !entry.fixed;

const covers = (entry: BurnInEntry, row: Judged) =>
  row.result === 'fail' &&
  row.parts !== undefined &&
  laneKey(row.lane) === entry.lane &&
  (entry.part === undefined || row.parts.includes(entry.part));

export function outcomeOf(entry: BurnInEntry, rows: readonly Judged[]): Outcome {
  const lanes = rows.filter(({ lane }) => laneKey(lane) === entry.lane);
  if (lanes.some((row) => covers(entry, row))) return 'alarm';
  const judged = lanes.length > 0 && lanes.every(({ result }) => result === 'pass');
  return judged ? 'clean' : 'not-judged';
}

export function step(
  entry: BurnInEntry,
  before: BurnInState | undefined,
  outcome: Outcome,
  counted: boolean,
  of: number,
): BurnInState {
  const epoch = epochOf(entry);
  const prior = before?.epoch === epoch ? before : { nights: 0, gates: false };
  if (prior.gates) return { check: entry.check, epoch, nights: prior.nights, gates: true };
  if (waits(entry) || outcome === 'alarm')
    return { check: entry.check, epoch, nights: 0, gates: false };
  const nights = prior.nights + (outcome === 'clean' && counted ? 1 : 0);
  return { check: entry.check, epoch, nights, gates: nights >= of };
}

const issueLink = (entry: BurnInEntry) => {
  const number = ISSUE.exec(entry.issue ?? '')?.[1];
  return number ? `[#${number}](${entry.issue})` : '';
};

const origin = (entry: BurnInEntry) =>
  entry.why === 'own-bug'
    ? `back in burn-in for its own bug (${entry.cause}), fixed by ${entry.fixed}`
    : `${entry.why} with ${entry.by}, ${entry.entered}`;

function told(
  entry: BurnInEntry,
  state: BurnInState,
  outcome: Outcome,
  counted: boolean,
  was: boolean,
  of: number,
): Pick<Standing, 'tonight' | 'cause'> {
  if (was)
    return {
      tonight: 'gates',
      cause: `has had its ${of} counted nights and gates: remove its entry from scripts/${BURN_IN_FILE}`,
    };
  if (waits(entry))
    return {
      tonight: outcome === 'alarm' ? 'reported' : 'waiting',
      cause: `back in burn-in for its own bug (${entry.cause}): its ${of} counted nights start when the entry names the fix (fixed)`,
    };
  if (outcome === 'alarm')
    return {
      tonight: 'reported',
      cause: `failed tonight, which fails no night in burn-in: find whether the check or the app is wrong; its ${of} counted nights start again (${origin(entry)})`,
    };
  if (outcome === 'not-judged')
    return {
      tonight: 'not-judged',
      cause: `its lanes were not judged tonight: its count stays (${origin(entry)})`,
    };
  if (!counted)
    return {
      tonight: 'not-judged',
      cause: `passed, on a night that does not count (not counted, or no night on ${NIGHT_BRANCH}): its count stays (${origin(entry)})`,
    };
  return {
    tonight: 'clean',
    cause: state.gates
      ? `its ${of}th counted night without an alarm: it gates from the next night on (${origin(entry)})`
      : origin(entry),
  };
}

export interface Applied<Row extends Judged> {
  readonly rows: Row[];
  readonly standings: Standing[];
}

export function applyBurnIn<Row extends Judged>(
  rows: readonly Row[],
  config: BurnInConfig,
  before: readonly BurnInState[],
  counted: boolean,
  reported: (row: Row, checks: readonly string[]) => Row,
): Applied<Row> {
  const { nights: of } = config;
  const judged = config.entries.map((entry) => {
    const prior = before.find(
      ({ check, epoch }) => check === entry.check && epoch === epochOf(entry),
    );
    const outcome = outcomeOf(entry, rows);
    const state = step(entry, prior, outcome, counted, of);
    const was = prior?.gates === true;
    const standing: Standing = {
      ...state,
      of,
      ...told(entry, state, outcome, counted, was, of),
      issue: issueLink(entry),
    };
    return { entry, standing, reports: !was };
  });
  const open = judged.filter(({ reports }) => reports).map(({ entry }) => entry);
  const out = rows.map((row) => {
    if (row.result !== 'fail' || row.parts === undefined) return row;
    const mine = open.filter((entry) => covers(entry, row));
    const whole = mine.some(({ part }) => part === undefined);
    const every =
      row.parts.length > 0 && row.parts.every((part) => mine.some((entry) => entry.part === part));
    return whole || every
      ? reported(
          row,
          mine.map(({ check }) => check),
        )
      : row;
  });
  return { rows: out, standings: judged.map(({ standing }) => standing) };
}

export function standingWord({ tonight, nights, of }: Standing): string {
  if (tonight === 'gates') return `gates (${nights}/${of})`;
  return `${tonight === 'reported' ? 'reported, ' : ''}burn-in (${nights}/${of})`;
}
