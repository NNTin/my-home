import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findings, kindOf } from './comments/scan.mjs';
import { NEVER_IN_BASELINE } from './eslint/comments.mjs';

export const NOT_COVERED = [
  /^packages\/sakuga-vfx\//,
  /^apps\/api\/drizzle\//,
  /(?:^|\/)__golden__\//,
  /^packages\/shared\/schema\/home-model\.schema\.json$/,
  /^pnpm-lock\.yaml$/,
  /\.sql$/,
  /\.md$/,
  /(?:^|\/)\.env\.example$/,
  /(?:^|\/)\.gitignore$/,
  /(?:^|\/)\.prettierignore$/,
  /(?:^|\/)LICENSE$/,
];

export const BASELINE = 'tools/comment-baseline.json';
export const UPDATE = 'pnpm lint:comments --update';

export const covered = (file) =>
  kindOf(file) !== undefined && !NOT_COVERED.some((pattern) => pattern.test(file));

const total = (counts) => Object.values(counts).reduce((sum, count) => sum + count, 0);

export const sorted = (counts) =>
  Object.fromEntries(
    Object.entries(counts)
      .filter(([, count]) => count > 0)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
  );

export const compare = (baseline, found, scope) => {
  const over = [];
  const under = [];
  for (const file of scope) {
    const count = found[file]?.length ?? 0;
    const allowed = baseline[file] ?? 0;
    if (count > allowed) over.push({ file, count, allowed });
    else if (count < allowed) under.push({ file, count, allowed });
  }
  return { over, under };
};

export const update = (baseline, counts) => {
  const next = sorted(counts);
  const raised = Object.keys(next).filter(
    (file) => baseline[file] !== undefined && next[file] > baseline[file],
  );
  if (raised.length > 0) return { refused: 'raises', files: raised };
  const added = Object.keys(next).filter((file) => baseline[file] === undefined);
  if (added.length > 0 && total(next) > total(baseline)) return { refused: 'adds', files: added };
  return { baseline: next };
};

const format = (counts) => `${JSON.stringify(sorted(counts), null, 2)}\n`;

const repoRoot = () =>
  execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();

const tracked = (repo) =>
  execFileSync('git', ['ls-files', '-z'], { cwd: repo, encoding: 'utf8' })
    .split('\0')
    .filter((file) => file !== '' && covered(file) && existsSync(path.join(repo, file)));

const scan = (repo, files) =>
  Object.fromEntries(
    files.map((file) => [file, findings(file, readFileSync(path.join(repo, file), 'utf8'))]),
  );

const neverInBaseline = (finding) => NEVER_IN_BASELINE.has(finding.message);

const baselined = (found) =>
  Object.fromEntries(
    Object.entries(found).map(([file, list]) => [
      file,
      list.filter((finding) => !neverInBaseline(finding)),
    ]),
  );

const counted = (found) =>
  Object.fromEntries(Object.entries(baselined(found)).map(([file, list]) => [file, list.length]));

const show = (file, finding) =>
  `${file}:${finding.line}  ${finding.message}${finding.comment ? `  ${finding.comment}` : ''}`;

export const main = (args, { log = console.log, error = console.error } = {}) => {
  const repo = repoRoot();
  const baselineFile = path.join(repo, BASELINE);
  const baseline = existsSync(baselineFile) ? JSON.parse(readFileSync(baselineFile, 'utf8')) : {};
  const updating = args.includes('--update');
  const named = args.filter((arg) => !arg.startsWith('--'));

  if (args.includes('--create')) {
    if (existsSync(baselineFile) || named.length > 0) {
      error(`--create writes ${BASELINE} once, for the whole repository: it exists, use --update.`);
      return 2;
    }
    const created = sorted(counted(scan(repo, tracked(repo))));
    writeFileSync(baselineFile, format(created));
    log(`${BASELINE}: ${total(created)} comments in ${Object.keys(created).length} files.`);
    return 0;
  }

  if (updating) {
    if (named.length > 0) {
      error('--update reads the whole repository: name no files.');
      return 2;
    }
    const result = update(baseline, counted(scan(repo, tracked(repo))));
    if (result.refused === 'raises') {
      error(`--update never raises a count. More comments than the baseline in:`);
      for (const file of result.files) error(`  ${file}`);
      return 1;
    }
    if (result.refused === 'adds') {
      error('--update accepts a new file only when the total does not rise. New files:');
      for (const file of result.files) error(`  ${file}`);
      return 1;
    }
    writeFileSync(baselineFile, format(result.baseline));
    log(
      `${BASELINE}: ${total(result.baseline)} comments in ${Object.keys(result.baseline).length} files.`,
    );
    return 0;
  }

  const scope =
    named.length > 0
      ? named
          .map((file) => path.relative(repo, path.resolve(file)).split(path.sep).join('/'))
          .filter((file) => covered(file) && existsSync(path.join(repo, file)))
      : [...new Set([...tracked(repo), ...Object.keys(baseline)])];
  const found = scan(
    repo,
    scope.filter((file) => existsSync(path.join(repo, file))),
  );
  const references = Object.entries(found).flatMap(([file, list]) =>
    list.filter(neverInBaseline).map((finding) => show(file, finding)),
  );
  for (const line of references) error(line);
  if (references.length > 0)
    error(`${references.length} issue or pull request references: no baseline allows one.\n`);
  const counts = baselined(found);
  const { over, under } = compare(baseline, counts, scope);
  for (const { file, count, allowed } of over) {
    for (const finding of counts[file]) error(show(file, finding));
    error(`${file}: ${count} comments, the baseline allows ${allowed}.\n`);
  }
  for (const { file, count, allowed } of under)
    error(
      `${file}: ${count} comments, the baseline says ${allowed}: lower the baseline: \`${UPDATE}\``,
    );
  if (references.length > 0 || over.length > 0 || under.length > 0) return 1;
  log(`comments: ${scope.length} files, none above or below ${BASELINE}.`);
  return 0;
};

if (process.argv[1] === fileURLToPath(import.meta.url))
  process.exitCode = main(process.argv.slice(2));
