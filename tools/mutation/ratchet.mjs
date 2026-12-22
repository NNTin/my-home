import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { linesIn, mutateEntries, REPO, reportFile, TARGETS } from './targets.mjs';

export const FLOORS = 'tools/mutation/floors.json';
export const WORKFLOW = '.github/workflows/nightly.yml';
const DETECTED = new Set(['Killed', 'Timeout']);
const UNDETECTED = new Set(['Survived', 'NoCoverage']);
const MOST_SURVIVORS = 60;

export function scoreOf(report) {
  const counts = { detected: 0, survived: 0, noCoverage: 0 };
  const survivors = [];
  for (const [file, { mutants }] of Object.entries(report.files ?? {}))
    for (const mutant of mutants) {
      if (DETECTED.has(mutant.status)) counts.detected += 1;
      if (!UNDETECTED.has(mutant.status)) continue;
      if (mutant.status === 'Survived') counts.survived += 1;
      else counts.noCoverage += 1;
      survivors.push({
        file,
        line: mutant.location.start.line,
        mutator: mutant.mutatorName,
        replacement: mutant.replacement ?? '',
        status: mutant.status,
      });
    }
  const valid = counts.detected + counts.survived + counts.noCoverage;
  const score = valid === 0 ? null : Math.floor((10000 * counts.detected) / valid) / 100;
  survivors.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
  return { ...counts, score, survivors };
}

export function verdict({ score, floor, today, reportOnlyUntil }) {
  const reportOnly = today < reportOnlyUntil;
  if (floor === undefined) return { ok: false, reportOnly, reason: 'has no floor' };
  if (score === null) return { ok: reportOnly, reportOnly, reason: 'ran no mutant' };
  if (score < floor)
    return { ok: reportOnly, reportOnly, reason: `is below its floor of ${floor}%` };
  return {
    ok: true,
    reportOnly,
    reason: score > floor ? `beats its floor of ${floor}%: raise it` : 'holds its floor',
  };
}

const oneLine = (text) => text.replace(/\s+/g, ' ').replace(/`/g, "'").slice(0, 80);

export function summary(target, result, judged) {
  const score = result.score === null ? 'no score' : `${result.score}%`;
  const lines = [
    `### Mutation: ${target}, ${score}`,
    '',
    `${result.detected} detected, ${result.survived} survived, ${result.noCoverage} without coverage. ` +
      `The score ${judged.reason}${judged.reportOnly ? ' (reported only until the floors hold)' : ''}.`,
    '',
  ];
  if (result.survivors.length === 0) return [...lines, 'No mutant survived.', ''].join('\n');
  lines.push('| Where | Mutator | Replacement | |', '| --- | --- | --- | --- |');
  for (const s of result.survivors.slice(0, MOST_SURVIVORS))
    lines.push(
      `| \`${s.file}:${s.line}\` | ${s.mutator} | \`${oneLine(s.replacement)}\` | ${s.status === 'NoCoverage' ? 'no coverage' : ''} |`,
    );
  if (result.survivors.length > MOST_SURVIVORS)
    lines.push('', `And ${result.survivors.length - MOST_SURVIVORS} more in the report artifact.`);
  return [...lines, ''].join('\n');
}

export function growth(before, after) {
  const found = [];
  for (const [target, floor] of Object.entries(before.floors ?? {})) {
    const now = after.floors?.[target];
    if (now !== undefined && now < floor)
      found.push(
        `${FLOORS}: the floor of ${target} went down from ${floor} to ${now}. Floors only go up: ` +
          'kill the surviving mutants, or exclude an equivalent one in its config (docs/testing.md).',
      );
  }
  return found;
}

export function coverage(targets, exists, read) {
  const split = new Map();
  for (const target of Object.values(targets))
    for (const entry of target.mutate)
      if (/:\d+-\d*$/.test(entry)) {
        const [{ file, from, to }] = mutateEntries({ mutate: [entry] });
        const key = `${target.package}/${file}`;
        split.set(key, [...(split.get(key) ?? []), { from, to }]);
      }
  const found = [];
  for (const [file, ranges] of split) {
    if (!exists(file)) continue;
    const last = linesIn(read(file));
    let next = 1;
    for (const { from, to } of [...ranges].sort((a, b) => a.from - b.from)) {
      if (from !== next)
        found.push(
          `${file}: the mutation ranges ${from > next ? 'leave out' : 'repeat'} lines ${Math.min(from, next)}-${Math.max(from, next) - 1}`,
        );
      next = Math.max(next, to === Infinity ? Infinity : to + 1);
    }
    if (next !== Infinity && next <= last)
      found.push(
        `${file}: the mutation ranges end at line ${next - 1} of ${last}: leave the last one open, ending in "-"`,
      );
  }
  return found;
}

export function sync({ floors, targets, workflow, exists, read }) {
  const found = [];
  const names = Object.keys(targets);
  for (const name of names) {
    if (typeof floors.floors?.[name] !== 'number') found.push(`${FLOORS}: ${name} has no floor`);
    const vitest = `${targets[name].package}/mutation/${name}.vitest.mts`;
    for (const file of [`tools/mutation/${name}.stryker.mjs`, vitest])
      if (!exists(file)) found.push(`${name}: ${file} is missing`);
    if (exists(vitest)) {
      const config = read(vitest);
      if (!config.includes('maxWorkers: 2'))
        found.push(`${name}: ${vitest} runs other than two workers`);
      if (targets[name].postgres && !config.includes('workerDatabase('))
        found.push(`${name}: ${vitest} shares one database between its workers`);
      for (const test of targets[name].tests)
        if (!config.includes(`'${test}'`))
          found.push(`${name}: ${vitest} does not include ${test}`);
    }
    if (!new RegExp(`target: ${name}\\b`).test(workflow))
      found.push(`${WORKFLOW}: the mutation job runs no ${name}`);
    for (const { file } of mutateEntries(targets[name]))
      if (!exists(path.join(targets[name].package, file)))
        found.push(`${name}: ${targets[name].package}/${file} no longer exists`);
  }
  found.push(...coverage(targets, exists, read));
  for (const name of Object.keys(floors.floors ?? {}))
    if (!names.includes(name)) found.push(`${FLOORS}: ${name} is no mutation target`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(floors.reportOnlyUntil ?? ''))
    found.push(`${FLOORS}: reportOnlyUntil is a date, YYYY-MM-DD`);
  return found;
}

const git = (args) =>
  execFileSync('git', args, { cwd: REPO, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const floorsAt = (commit) => {
  const listed = git(['ls-tree', '--name-only', commit, '--', FLOORS]).trim();
  return listed === '' ? { floors: {} } : JSON.parse(git(['show', `${commit}:${FLOORS}`]));
};
const readJson = (file) => JSON.parse(readFileSync(path.join(REPO, file), 'utf8'));

export function main(
  argv = process.argv.slice(2),
  { out = console.log, error = console.error, today = new Date().toISOString().slice(0, 10) } = {},
) {
  const floors = readJson(FLOORS);
  if (argv[0] === '--report') {
    const target = argv[1] ?? '';
    const file = reportFile(target);
    if (!existsSync(file)) {
      const reportOnly = today < floors.reportOnlyUntil;
      out(
        `### Mutation: ${target}, no score\n\nThe run did not finish within its time${reportOnly ? ' (reported only until the floors hold)' : ''}.\n`,
      );
      error(`${target}: no report at ${path.relative(REPO, file)}: the run did not finish`);
      return reportOnly ? 0 : 1;
    }
    const result = scoreOf(JSON.parse(readFileSync(file, 'utf8')));
    const judged = verdict({
      score: result.score,
      floor: floors.floors?.[target],
      today,
      reportOnlyUntil: floors.reportOnlyUntil,
    });
    out(summary(target, result, judged));
    if (!judged.ok) error(`${target}: ${result.score ?? 'no'}% ${judged.reason}`);
    return judged.ok ? 0 : 1;
  }
  const found =
    argv[0] === '--diff'
      ? growth(floorsAt(git(['merge-base', argv[1], argv[2]]).trim()), floorsAt(argv[2]))
      : sync({
          floors,
          targets: TARGETS,
          workflow: readFileSync(path.join(REPO, WORKFLOW), 'utf8'),
          exists: (file) => existsSync(path.join(REPO, file)),
          read: (file) => readFileSync(path.join(REPO, file), 'utf8'),
        });
  for (const problem of found) error(problem);
  return found.length > 0 ? 1 : 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = main();
