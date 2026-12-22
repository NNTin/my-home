import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  baseOf,
  pullRequestOf,
} from '../../.claude/skills/my-home-environments/src/client/docs-only.ts';
import { scoreOf } from './ratchet.mjs';
import { mutateEntries, REPO, reportFile, TARGETS } from './targets.mjs';

export function changedLines(diff) {
  const lines = {};
  let file;
  for (const line of diff.split('\n')) {
    const header = /^\+\+\+ (?:b\/(.*)|\/dev\/null)$/.exec(line);
    if (header) {
      file = header[1];
      continue;
    }
    const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/.exec(line);
    if (!hunk || file === undefined) continue;
    const start = Number(hunk[1]);
    const count = hunk[2] === undefined ? 1 : Number(hunk[2]);
    if (count > 0) (lines[file] ??= []).push([start, start + count - 1]);
  }
  return lines;
}

const globOf = (pattern) =>
  new RegExp(
    `^${pattern
      .split(/(\*\*\/|\*)/)
      .map((part) =>
        part === '**/'
          ? '(?:.*/)?'
          : part === '*'
            ? '[^/]*'
            : part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'),
      )
      .join('')}$`,
  );

export function testsChanged(name, files, targets, before) {
  const target = targets[name];
  const was = before[name];
  if (!was || JSON.stringify([...was.tests].sort()) !== JSON.stringify([...target.tests].sort()))
    return true;
  if (files.includes(`${target.package}/mutation/${name}.vitest.mts`)) return true;
  const tests = [...target.tests, ...was.tests].map(globOf);
  return files.some(
    (file) =>
      file.startsWith(`${target.package}/`) &&
      tests.some((test) => test.test(file.slice(target.package.length + 1))),
  );
}

export function plan(lines, targets = TARGETS, files = [], before = targets) {
  const entries = [];
  for (const [target, { package: dir, mutate, postgres }] of Object.entries(targets)) {
    if (testsChanged(target, files, targets, before)) {
      entries.push({ target, package: dir, postgres: Boolean(postgres), mutate: '', full: true });
      continue;
    }
    const ranges = mutateEntries({ mutate }).flatMap(({ file, from: start, to: end }) =>
      (lines[`${dir}/${file}`] ?? []).flatMap(([from, to]) => {
        const [a, b] = [Math.max(from, start), Math.min(to, end)];
        return a <= b ? [`${file}:${a}-${b}`] : [];
      }),
    );
    if (ranges.length > 0)
      entries.push({
        target,
        package: dir,
        postgres: Boolean(postgres),
        mutate: ranges.join(','),
        full: false,
      });
  }
  return entries;
}

const inRanges = (ranges, file, line) =>
  ranges
    .split(',')
    .map((range) => /^(.*):(\d+)-(\d+)$/.exec(range))
    .some((m) => m !== null && m[1] === file && line >= Number(m[2]) && line <= Number(m[3]));

export function changedSummary(target, ranges, report, seconds) {
  const result = scoreOf(report);
  const survivors = result.survivors.filter((s) => inRanges(ranges, s.file, s.line));
  const time = seconds === undefined ? '' : `, in ${Math.round(seconds)} s`;
  const head = [
    `### Mutation of the changed lines: ${target}${time}`,
    '',
    `${result.detected} detected, ${result.survived} survived, ${result.noCoverage} without coverage ` +
      `(${result.score === null ? 'no mutant on these lines' : `${result.score}%`}). ` +
      'Reported only: it never blocks the pull request (docs/testing.md).',
    '',
  ];
  if (survivors.length === 0)
    return [...head, 'No mutant survives on the changed lines.', ''].join('\n');
  return [
    ...head,
    '| Where | Mutator | Replacement | |',
    '| --- | --- | --- | --- |',
    ...survivors.map(
      (s) =>
        `| \`${s.file}:${s.line}\` | ${s.mutator} | \`${s.replacement.replace(/\s+/g, ' ').replace(/`/g, "'").slice(0, 80)}\` | ${s.status === 'NoCoverage' ? 'no coverage' : ''} |`,
    ),
    '',
  ].join('\n');
}

const git = (args) =>
  execFileSync('git', args, {
    cwd: REPO,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 64 << 20,
  });

export function rangeOf(event) {
  const pullRequest = pullRequestOf(event);
  return { base: baseOf(pullRequest), head: pullRequest.head };
}

async function targetsAt(commit) {
  const dir = mkdtempSync(path.join(tmpdir(), 'mutation-targets-'));
  try {
    const file = path.join(dir, 'targets.mjs');
    writeFileSync(file, git(['show', `${commit}:tools/mutation/targets.mjs`]));
    return (await import(pathToFileURL(file).href)).TARGETS;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export async function main(argv = process.argv.slice(2), { out = console.log } = {}) {
  if (argv[0] === '--plan') {
    const { base: from, head } =
      argv[1] === '--event'
        ? rangeOf(JSON.parse(readFileSync(argv[2], 'utf8')))
        : { base: argv[1], head: argv[2] };
    const base = git(['merge-base', from, head]).trim();
    const files = git(['diff', '--name-only', '--no-renames', base, head]).split('\n');
    const lines = changedLines(git(['diff', '-U0', base, head]));
    out(JSON.stringify(plan(lines, TARGETS, files, await targetsAt(base))));
    return 0;
  }
  if (argv[0] === '--report') {
    const [, target = '', ranges = '', seconds] = argv;
    const file = reportFile(target);
    if (!existsSync(file)) {
      out(
        `### Mutation of the changed lines: ${target}\n\nThe run did not finish within its time; nothing to report.\n`,
      );
      return 0;
    }
    out(
      changedSummary(
        target,
        ranges,
        JSON.parse(readFileSync(file, 'utf8')),
        seconds && Number(seconds),
      ),
    );
    return 0;
  }
  out(
    'Usage: changed.mjs --plan <base> <head> | --plan --event <path> | --report <target> <ranges> [seconds]',
  );
  return 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = await main();
