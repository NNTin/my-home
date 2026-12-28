import { existsSync } from 'node:fs';
import { appendFile, readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { parseOptions } from '../args';
import { ghJson } from '../client/gh';
import { jsonOf } from '../client/json';
import { CheckError, type Io, type Result, UsageError } from '../exit';
import { propertiesLane, type Recorded } from '../night/decide';
import {
  ExecSummary,
  type Finding,
  findingText,
  homeText,
  issueFor,
  issueTitle,
  type PackageRun,
  readNight,
  type Sighting,
  VitestReport,
} from '../night/findings';
import { redact, secretsOf } from '../redact';
import { findingsConfig, needed, type NightDeps, told } from './night-lane';
import { NIGHT_BRANCH } from '../night/branches';

export const PROPERTIES = 'properties';

const Named = z.object({ name: z.string() });
const Issues = z.array(z.object({ number: z.number(), title: z.string(), url: z.string() }));

async function jsonFiles(dir: string): Promise<string[]> {
  if (!existsSync(dir)) return [];
  const names = (await readdir(dir)).filter((name) => name.endsWith('.json'));
  return Promise.all(names.toSorted().map((name) => readFile(path.join(dir, name), 'utf8')));
}

async function packagesOf(summaryFile: string, reportsDir: string): Promise<PackageRun[] | null> {
  const summary = existsSync(summaryFile)
    ? jsonOf(ExecSummary, await readFile(summaryFile, 'utf8'))
    : null;
  if (!summary) return null;
  const reports = (await jsonFiles(reportsDir)).flatMap((text) => {
    const report = jsonOf(VitestReport, text);
    return report ? [report] : [];
  });
  return Promise.all(
    Object.entries(summary.executionStatus).map(async ([dir, { status, message }]) => {
      const manifest = path.join(dir, 'package.json');
      const named = existsSync(manifest) ? jsonOf(Named, await readFile(manifest, 'utf8')) : null;
      const report = reports.find(
        ({ testResults }) =>
          testResults.length > 0 && testResults.every(({ name }) => name.startsWith(`${dir}/`)),
      );
      return {
        name: named?.name ?? dir,
        status,
        message: message ?? '',
        report: report ?? null,
      };
    }),
  );
}

async function homeTexts(dir: string): Promise<string[]> {
  const texts = await jsonFiles(dir);
  const homes = texts.flatMap((text) => {
    const home = jsonOf(z.record(z.string(), z.unknown()), text);
    return home ? [home] : [];
  });
  if (!homes.length || homes.length !== texts.length)
    throw new CheckError(
      `no home in ${dir}: without it nothing tells a counterexample from the house's own text`,
    );
  return homeText(homes);
}

async function record(
  run: NightDeps,
  findings: readonly Finding[],
  seen: Sighting,
  failures: string[],
): Promise<Recorded[]> {
  const repo = run.env.GITHUB_REPOSITORY ?? '';
  const secrets = secretsOf(run.env);
  let open: z.infer<typeof Issues>;
  try {
    const listed = await ghJson(
      run.gh,
      [
        'issue',
        'list',
        '--repo',
        repo,
        '--state',
        'open',
        '--limit',
        '500',
        '--json',
        'number,title,url',
      ],
      Issues,
    );
    if (!listed.ok) throw new CheckError(listed.message);
    open = listed.value;
  } catch (error) {
    failures.push(
      `the open issues could not be listed, so ${findings.length} found left no issue: ${error instanceof Error ? error.message : String(error)}`,
    );
    return [];
  }
  const byKey = new Map<string, Finding[]>();
  for (const finding of findings)
    byKey.set(finding.key, [...(byKey.get(finding.key) ?? []), finding]);
  const recorded: Recorded[] = [];
  for (const [key, group] of byKey) {
    const title = issueTitle(key);
    const existing = issueFor(title, open);
    const body = redact(findingText(group, seen, existing !== null), secrets);
    const written = existing
      ? await run.gh(
          ['issue', 'comment', String(existing.number), '--repo', repo, '--body-file', '-'],
          body,
        )
      : await run.gh(
          ['issue', 'create', '--repo', repo, '--title', title, '--body-file', '-'],
          body,
        );
    if (!written.ok) {
      failures.push(`the finding "${key}" left no issue: ${written.message}`);
      continue;
    }
    const url = existing?.url ?? written.stdout.trim().split('\n').at(-1) ?? '';
    const number = existing?.number ?? Number(/\/issues\/(\d+)/.exec(url)?.[1]);
    if (!Number.isInteger(number)) {
      failures.push(`the finding "${key}" left no issue: gh named none (${url.slice(0, 80)})`);
      continue;
    }
    recorded.push({ key, number, url });
  }
  return recorded;
}

function report(
  findings: readonly Finding[],
  recorded: readonly Recorded[],
  failures: readonly string[],
): string {
  const issue = (key: string) => {
    const found = recorded.find((one) => one.key === key);
    return found ? `, issue [#${found.number}](${found.url})` : '';
  };
  const lines = [
    ...findings.map(
      ({ key, seed, path: at, file }) =>
        `- found: \`${key.replace(/`/g, "'")}\` (${file}), seed \`${seed}\`, path \`${at}\`${issue(key)}`,
    ),
    ...failures.map((failure) => `- failed: ${failure}`),
  ];
  return `### The property search\n\nReplay a seed with \`PROPERTY_SEED=<seed>\`; the fix adds the counterexample as an \`examples\` entry (docs/testing.md).\n\n${lines.join('\n')}\n`;
}

export async function properties(run: NightDeps, args: readonly string[], io: Io): Promise<Result> {
  const options = parseOptions(args, {
    exit: 'value',
    summary: 'value',
    reports: 'value',
    homes: 'value',
    out: 'value',
  });
  if (options.positionals.length) throw new UsageError(`unexpected '${options.positionals[0]}'`);
  const out = needed(options, 'out');
  const summaryFile = needed(options, 'summary');
  const reportsDir = needed(options, 'reports');
  const homes = needed(options, 'homes');
  const code = Number(needed(options, 'exit'));
  if (!Number.isInteger(code)) throw new UsageError('--exit is the exit code of the suites');
  if (code === 0) return told(run, propertiesLane(PROPERTIES, [], []), out, io);

  const packages = await packagesOf(summaryFile, reportsDir);
  if (!packages)
    return told(
      run,
      propertiesLane(
        PROPERTIES,
        [],
        [`the suites ended with exit ${code} and pnpm left no summary of its packages`],
      ),
      out,
      io,
    );
  const root = path.resolve(run.env.GITHUB_WORKSPACE || '.');
  const { findings, failures } = readNight(packages, root);
  if (!findings.length && !failures.length)
    failures.push(`the suites ended with exit ${code}, though no package is named as failed`);

  const branch = run.env.GITHUB_REF_NAME ?? '';
  let recorded: Recorded[] = [];
  if (branch !== NIGHT_BRANCH)
    failures.push(
      ...findings.map(
        ({ key, seed, path: at }) =>
          `found on ${branch}, where a finding opens no issue and fails: "${key}" (seed ${seed}, path ${at})`,
      ),
    );
  else if (findings.length) {
    const { limitDays } = await findingsConfig(run);
    const server = run.env.GITHUB_SERVER_URL || 'https://github.com';
    recorded = await record(
      run,
      findings,
      {
        commit: run.env.GITHUB_SHA ?? '',
        runUrl: `${server}/${run.env.GITHUB_REPOSITORY ?? ''}/actions/runs/${run.env.RUN_ID ?? ''}`,
        texts: await homeTexts(homes),
        limitDays,
      },
      failures,
    );
  }
  const text = report(findings, recorded, failures);
  if (run.env.GITHUB_STEP_SUMMARY) await appendFile(run.env.GITHUB_STEP_SUMMARY, text);
  io.out(text);
  return told(run, propertiesLane(PROPERTIES, recorded, failures), out, io);
}
