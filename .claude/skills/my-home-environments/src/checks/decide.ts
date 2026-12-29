import { z } from 'zod';
import { UsageError } from '../exit';

export const CheckResult = z.object({
  result: z.enum(['pass', 'fail', 'not-counted']),
  cause: z.string(),
  parts: z.array(z.string()).optional(),
});

export type CheckResult = z.infer<typeof CheckResult>;

export const resultFile = (out: string, check: string) => `${out}/${check}.result.json`;

export const CHECKS = [
  'walk',
  'camera',
  'compass',
  'light',
  'mobile',
  'catalog',
  'visual-diff',
  'mcp',
  'mcp-app',
  'live',
  'perf',
] as const;

export type Check = (typeof CHECKS)[number];

const SHARDED: readonly Check[] = ['light', 'mobile', 'catalog', 'visual-diff', 'perf'];

export function checkOf(name: string | undefined): Check {
  if (!(CHECKS as readonly string[]).includes(name ?? '')) {
    throw new UsageError(`unknown check '${name ?? ''}' (checks: ${CHECKS.join(', ')})`);
  }
  return name as Check;
}

export function shardOf(check: Check, shard: string | undefined): string {
  if (shard === undefined) return '';
  if (!SHARDED.includes(check)) throw new UsageError(`${check} is not sharded`);
  const match = /^([0-9]+)\/([0-9]+)$/.exec(shard);
  const index = Number(match?.[1]);
  const count = Number(match?.[2]);
  if (!match || index < 1 || index > count) {
    throw new UsageError('--shard must be I/N with 1 <= I <= N, e.g. 2/4');
  }
  return shard;
}

export interface Step {
  readonly script: string;
  readonly args: readonly string[];
  readonly env: Readonly<Record<string, string>>;
}

export function stepOf(
  check: Exclude<Check, 'visual-diff'>,
  where: string,
  out: string,
  shard: string,
  env: NodeJS.ProcessEnv,
): Step {
  const shardArgs = shard ? ['--shard', shard] : [];
  const png = (name: string) => ['--out', `${out}/${name}.png`];
  switch (check) {
    case 'walk':
    case 'camera':
    case 'compass':
      return { script: `${check}-smoke.sh`, args: [where, ...png(check)], env: {} };
    case 'mcp':
      return { script: 'mcp.sh', args: [where, 'check'], env: {} };
    case 'mcp-app':
      return { script: 'mcp-app-smoke.sh', args: [where, ...png('mcp-app')], env: {} };
    case 'live':
      return { script: 'live-smoke.sh', args: [where], env: {} };
    case 'perf':
      return { script: 'perf-smoke.sh', args: [where, ...shardArgs], env: {} };
    case 'light':
      return { script: 'light-smoke.sh', args: [where, ...shardArgs], env: {} };
    case 'mobile':
      return { script: 'mobile-smoke.sh', args: [where, ...png('mobile'), ...shardArgs], env: {} };
    case 'catalog':
      return {
        script: 'catalog-smoke.sh',
        args: [where, ...png('catalog'), ...shardArgs],
        env: { SITE_TOKEN_MIN_TTL: env.SITE_TOKEN_MIN_TTL || '2700' },
      };
  }
}

export interface Seen {
  readonly commit: string;
  readonly page: string;
  readonly apiRelease: string;
  readonly pageRelease: string;
}

export function runs(seen: Seen, commit: string, release: string): boolean {
  if (seen.commit !== commit || seen.page !== commit) return false;
  return !release || (seen.apiRelease === release && seen.pageRelease === release);
}

export function ranText(seen: Seen, release: string): string {
  const ran = `${seen.commit || 'an unknown commit'} (its page: ${seen.page || 'unknown'})`;
  return release
    ? `${ran}, release ${seen.apiRelease || 'unknown'} (its page: ${seen.pageRelease || 'unknown'})`
    : ran;
}

export function pageText(body: string): string {
  return body.replace(/\s/g, '').slice(0, 64);
}

export function edgeLocationOf(trace: string): string {
  return /^colo=([A-Z]{3})\r?$/m.exec(trace)?.[1] ?? '';
}

export function servedBy(where: string, location: string): string {
  return `edge  ${where} is served to this machine by Cloudflare's location ${location || 'not known'}\n`;
}

export interface Counted {
  readonly name: string;
  readonly where: string;
  readonly commit: string;
  readonly release: string;
}

export interface NotCountedText {
  readonly summary: string;
  readonly warning: string;
  readonly cause: string;
}

export function anotherDeploy(at: Counted, seen: Seen, when: 'before' | 'after'): NotCountedText {
  const ran = ranText(seen, at.release);
  const wanted = `${at.commit}${at.release ? ` (release ${at.release})` : ''}`;
  return {
    cause: `another deploy came first: ${at.where} ran ${ran} ${when} the check, not ${wanted}`,
    summary: `### ${at.name} on ${at.where}: not counted\n\nIt ran ${ran} ${when} the check, not ${wanted}: another deploy came first, or this one has not rolled out yet. Run the job again once this commit is deployed.\n`,
    warning: `${at.where} runs ${ran} ${when} the check, not ${wanted}: another deploy came first, run it again`,
  };
}

export function dataEdited(at: Counted): NotCountedText {
  return {
    cause: `the placements, overrides or notes on ${at.where} were edited while the views were shot`,
    summary: `### ${at.name} on ${at.where}: not counted\n\nThe placements, overrides or notes there were changed while the views were shot (someone edited them there), so the two shoots show different data. Run the job again.\n`,
    warning: `the placements, overrides or notes on ${at.where} changed during the check: not counted, run it again`,
  };
}

export function compareFails(table: string): boolean {
  const rows = table.split('\n').filter((line) => line.startsWith('| '));
  if (!rows.length) return true;
  return rows.some((row) => row.includes('| DIFFERS |'));
}

export function prefixTimes(output: string, prefix: string): string {
  return output.replace(/^time {2}/gm, `time  ${prefix}/`);
}

export interface Report {
  readonly at: Counted;
  readonly passed: boolean;
  readonly log: string;
  readonly compare: string | null;
}

const fields = (lines: readonly string[], prefix: string) =>
  lines
    .filter((line) => line.startsWith(prefix))
    .map((line) => line.slice(prefix.length).split('\t'));

export function budgetTables(lines: readonly string[]): string {
  const parts: string[] = [];
  const counted = fields(lines, 'count  ');
  if (counted.length) parts.push('\n| Counted | Measured | Budget |\n| --- | --- | --- |\n');
  for (const [name = '', value = '', budget = ''] of counted)
    parts.push(`| ${name} | ${value === budget ? value : `**${value}**`} | ${budget} |\n`);
  const timed = fields(lines, 'timed  ');
  if (timed.length)
    parts.push('\n| Timed, reported only | Median | Samples, ms |\n| --- | --- | --- |\n');
  for (const [name = '', middle = '', samples = ''] of timed)
    parts.push(`| ${name} | ${middle} | ${samples} |\n`);
  return parts.join('');
}

export function summaryOf(report: Report): string {
  const { at, log } = report;
  const lines = log.split('\n');
  const parts = [
    `### ${at.name} on ${at.where} at ${at.commit.slice(0, 7)}: ${report.passed ? 'passed' : 'FAILED'}\n\n`,
  ];
  const shard = lines.find((line) => line.startsWith('shard  '));
  if (shard) parts.push(`Shard: ${shard.slice(7)}\n\n`);
  if (report.compare) {
    parts.push(
      'Two shoots of every view, compared, and the first against the baseline:\n\n',
      report.compare,
    );
  } else {
    parts.push(`${lines.filter((line) => line.startsWith('ok ')).length} checks passed.\n\n`);
    for (const line of lines.filter((line) => /^(FAIL|FAILED|over|skip) /.test(line)))
      parts.push(`- ${line}\n`);
    parts.push(budgetTables(lines));
  }
  parts.push('\n<details><summary>Time per part</summary>\n\n| Part | Seconds |\n| --- | --- |\n');
  for (const line of lines) {
    const [first, part, seconds] = line.trim().split(/\s+/);
    if (first === 'time') parts.push(`| ${part ?? ''} | ${seconds ?? ''} |\n`);
  }
  parts.push('\n</details>\n\n');
  return parts.join('');
}

export function unanswered(at: Counted, seen: Seen, when: 'before' | 'after'): NotCountedText {
  const ran = ranText(seen, at.release);
  return {
    cause: `${at.where} did not answer which commit it runs ${when} the check (it said ${ran})`,
    summary: `### ${at.name} on ${at.where}: not counted\n\n${at.where} did not answer which commit it runs ${when} the check: its api's /api/health/live or its page gave no answer (it said ${ran}). Run the job again.\n`,
    warning: `${at.where} did not answer which commit it runs ${when} the check (it said ${ran}): run it again`,
  };
}
