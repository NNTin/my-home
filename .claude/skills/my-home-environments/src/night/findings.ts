import { z } from 'zod';

export const FindingsConfig = z.object({ limitDays: z.number().int().positive() });
export type FindingsConfig = z.infer<typeof FindingsConfig>;

export const ExecSummary = z.object({
  executionStatus: z.record(
    z.string(),
    z.object({ status: z.string(), message: z.string().optional() }),
  ),
});
export type ExecSummary = z.infer<typeof ExecSummary>;

export const VitestReport = z.object({
  testResults: z.array(
    z.object({
      name: z.string(),
      status: z.string(),
      message: z.string().optional(),
      assertionResults: z.array(
        z.object({
          ancestorTitles: z.array(z.string()),
          title: z.string(),
          status: z.string(),
          failureMessages: z.array(z.string()),
        }),
      ),
    }),
  ),
});
export type VitestReport = z.infer<typeof VitestReport>;

export interface PackageRun {
  readonly name: string;
  readonly status: string;
  readonly message: string;
  readonly report: VitestReport | null;
}

export interface Counterexample {
  readonly seed: number;
  readonly path: string;
  readonly runs: number;
  readonly shrunk: number;
  readonly counterexample: string;
}

export interface Finding extends Counterexample {
  readonly key: string;
  readonly package: string;
  readonly test: string;
  readonly file: string;
}

export interface OpenIssue {
  readonly number: number;
  readonly title: string;
  readonly url: string;
  readonly createdAt?: string | undefined;
}

export const OpenFinding = z.object({
  number: z.number(),
  title: z.string(),
  url: z.string(),
  days: z.number(),
  stale: z.boolean(),
});
export type OpenFinding = z.infer<typeof OpenFinding>;

export const TITLE_PREFIX = '[property] ';
const TITLE_LENGTH = 240;
const COUNTEREXAMPLE_LENGTH = 4000;
const DAY = 24 * 60 * 60 * 1000;

const ANSI = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g');
const FAILED =
  /Property failed after (\d+) tests?\n\{ seed: (-?\d+), path: "([^"\n]*)", endOnFailure: true \}\nCounterexample: ([\s\S]*?)\nShrunk (\d+) time\(s\)/;
const TIMED_OUT = /Property timeout: exceeded limit/;

export function counterexampleOf(message: string): Counterexample | null {
  const text = message.replace(ANSI, '');
  const found = FAILED.exec(text);
  if (!found || TIMED_OUT.test(text)) return null;
  return {
    runs: Number(found[1]),
    seed: Number(found[2]),
    path: found[3] ?? '',
    counterexample: found[4] ?? '',
    shrunk: Number(found[5]),
  };
}

const shortName = (name: string) => name.replace(/^@[^/]+\//, '');

export function findingKey(packageName: string, test: string): string {
  return `${shortName(packageName)}: ${test}`;
}

export function issueTitle(key: string): string {
  return `${TITLE_PREFIX}${key}`.replace(/\s+/g, ' ').slice(0, TITLE_LENGTH).trimEnd();
}

export function issueFor(title: string, open: readonly OpenIssue[]): OpenIssue | null {
  return (
    open.filter((issue) => issue.title === title).toSorted((a, b) => a.number - b.number)[0] ?? null
  );
}

const firstLine = (text: string) =>
  (text.replace(ANSI, '').trim().split('\n')[0] ?? '').slice(0, 200);

function relative(file: string, root: string): string {
  return file.startsWith(`${root}/`) ? file.slice(root.length + 1) : file;
}

function readReport(
  run: PackageRun,
  report: VitestReport,
  root: string,
): { findings: Finding[]; failures: string[] } {
  const findings: Finding[] = [];
  const failures: string[] = [];
  for (const file of report.testResults) {
    const at = relative(file.name, root);
    const failed = file.assertionResults.filter(({ status }) => status === 'failed');
    if (file.status === 'failed' && !failed.length)
      failures.push(
        `${run.name}: ${at} failed outside a test: ${firstLine(file.message ?? '') || 'no message'}`,
      );
    for (const one of failed) {
      const titles = one.ancestorTitles.filter((title) => title && title !== file.name);
      const test = [...titles, one.title].join(' › ');
      const examples = one.failureMessages.map(counterexampleOf);
      const first = examples[0];
      if (first && examples.every(Boolean))
        findings.push({
          ...first,
          key: findingKey(run.name, test),
          package: run.name,
          test,
          file: at,
        });
      else
        failures.push(
          `${run.name}: "${test}" (${at}) failed without a counterexample: ${firstLine(one.failureMessages.find((message) => !counterexampleOf(message)) ?? '') || 'no message'}`,
        );
    }
  }
  return { findings, failures };
}

export function readNight(
  packages: readonly PackageRun[],
  root: string,
): { findings: Finding[]; failures: string[] } {
  const findings: Finding[] = [];
  const failures: string[] = [];
  for (const run of packages) {
    if (run.status === 'passed') continue;
    if (run.status !== 'failure') {
      failures.push(`${run.name}: its tests did not run to an end (${run.status})`);
      continue;
    }
    if (!run.report) {
      failures.push(
        `${run.name}: failed and left no report of its tests (${run.message || 'no message'})`,
      );
      continue;
    }
    const read = readReport(run, run.report, root);
    if (!read.findings.length && !read.failures.length)
      failures.push(
        `${run.name}: failed, and its report names no failed test (${run.message || 'no message'})`,
      );
    findings.push(...read.findings);
    failures.push(...read.failures);
  }
  return { findings, failures };
}

const CODE = /^[#a-z0-9][a-z0-9_.:/#-]*$/;
export const HOME_TEXT = '[text of data/homes]';

export function homeText(homes: readonly unknown[]): string[] {
  const found = new Set<string>();
  const walk = (value: unknown) => {
    if (typeof value === 'string') {
      if (!CODE.test(value)) found.add(value);
    } else if (Array.isArray(value)) value.forEach(walk);
    else if (value && typeof value === 'object') Object.values(value).forEach(walk);
  };
  homes.forEach(walk);
  return [...found].toSorted((a, b) => b.length - a.length);
}

export function withoutHomeText(text: string, texts: readonly string[]): string {
  let out = text;
  for (const one of texts) {
    out = out.split(JSON.stringify(one)).join(JSON.stringify(HOME_TEXT));
    if (one.length >= 8 && /\s/.test(one)) out = out.split(one).join(HOME_TEXT);
  }
  return out;
}

function fenced(text: string): string {
  const cut =
    text.length > COUNTEREXAMPLE_LENGTH
      ? `${text.slice(0, COUNTEREXAMPLE_LENGTH)}\n… ${text.length - COUNTEREXAMPLE_LENGTH} more characters: replay the seed for all of it`
      : text;
  return `\`\`\`\`text\n${cut.replace(/`{4,}/g, '```')}\n\`\`\`\``;
}

const inCode = (text: string) => `\`${text.replace(/`/g, "'")}\``;

export interface Sighting {
  readonly commit: string;
  readonly runUrl: string;
  readonly texts: readonly string[];
  readonly limitDays: number;
}

function sightingText(finding: Finding, seen: Sighting): string {
  const inPackage = finding.file.split('/').slice(2).join('/') || finding.file;
  return [
    `- Property: ${inCode(finding.key)}`,
    `- File: ${inCode(finding.file)}`,
    `- Seed: \`${finding.seed}\``,
    `- Path: ${inCode(finding.path)}`,
    `- Failed after ${finding.runs} case${finding.runs === 1 ? '' : 's'}, shrunk ${finding.shrunk} time${finding.shrunk === 1 ? '' : 's'}`,
    `- Commit: ${seen.commit}`,
    `- Run: ${seen.runUrl}`,
    '',
    'The shrunk counterexample, the tuple of the property’s arguments:',
    '',
    fenced(withoutHomeText(finding.counterexample, seen.texts)),
    '',
    `Replay: \`PROPERTY_SEED=${finding.seed} pnpm --filter ${finding.package} exec vitest run ${inPackage.replace(/`/g, '')}\``,
  ].join('\n');
}

export function findingText(findings: readonly Finding[], seen: Sighting, again: boolean): string {
  const head = again
    ? 'The nightly found this property failing again, with another random seed.'
    : 'A random seed of the nightly found an input for which this property does not hold.';
  const foot = again
    ? []
    : [
        '',
        `The fix adds the counterexample to the property as a fixed \`examples\` entry, so that every pull request runs it, and closes this issue (docs/testing.md § A finding of the nightly). A finding open for more than ${seen.limitDays} days fails the night.`,
      ];
  return [
    head,
    '',
    findings.map((finding) => sightingText(finding, seen)).join('\n\n'),
    ...foot,
    '',
  ].join('\n');
}

export function openFindings(
  issues: readonly OpenIssue[],
  now: Date,
  limitDays: number,
): OpenFinding[] {
  return issues
    .filter(({ title }) => title.startsWith(TITLE_PREFIX))
    .map(({ number, title, url, createdAt }) => {
      const age = now.getTime() - Date.parse(createdAt ?? '');
      const known = Number.isFinite(age);
      return {
        number,
        title,
        url,
        days: known ? Math.max(0, Math.floor(age / DAY)) : -1,
        stale: !known || age > limitDays * DAY,
      };
    })
    .toSorted((a, b) => a.number - b.number);
}
