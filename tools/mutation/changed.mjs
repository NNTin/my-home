import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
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

export function plan(lines, targets = TARGETS) {
  const entries = [];
  for (const [target, { package: dir, mutate, postgres }] of Object.entries(targets)) {
    const ranges = mutateEntries({ mutate }).flatMap(({ file, from: start, to: end }) =>
      (lines[`${dir}/${file}`] ?? []).flatMap(([from, to]) => {
        const [a, b] = [Math.max(from, start), Math.min(to, end)];
        return a <= b ? [`${file}:${a}-${b}`] : [];
      }),
    );
    if (ranges.length > 0)
      entries.push({ target, package: dir, postgres: Boolean(postgres), mutate: ranges.join(',') });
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

export function main(argv = process.argv.slice(2), { out = console.log } = {}) {
  if (argv[0] === '--plan') {
    const base = git(['merge-base', argv[1], argv[2]]).trim();
    out(JSON.stringify(plan(changedLines(git(['diff', '-U0', base, argv[2]])))));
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
  out('Usage: changed.mjs --plan <base> <head> | --report <target> <ranges> [seconds]');
  return 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = main();
