import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findings, kindOf } from './comments/scan.mjs';

export const NOT_COVERED = [
  /^packages\/sakuga-vfx\//,
  /^apps\/api\/drizzle\//,
  /(?:^|\/)__golden__\//,
  /^packages\/shared\/schema\/home-model\.schema\.json$/,
  /^pnpm-lock\.yaml$/,
  /\.sql$/,
  /(?:^|\/)\.env\.example$/,
  /(?:^|\/)\.gitignore$/,
  /(?:^|\/)\.prettierignore$/,
  /(?:^|\/)LICENSE$/,
  /^apps\/android\/gradle\/verification-metadata\.xml$/,
];

export const covered = (file) =>
  kindOf(file) !== undefined && !NOT_COVERED.some((pattern) => pattern.test(file));

const repoRoot = () =>
  execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();

const tracked = (repo) =>
  execFileSync('git', ['ls-files', '-z'], { cwd: repo, encoding: 'utf8' })
    .split('\0')
    .filter(
      (file) =>
        file !== '' &&
        covered(file) &&
        existsSync(path.join(repo, file)) &&
        !lstatSync(path.join(repo, file)).isSymbolicLink(),
    );

const show = (file, finding) =>
  `${file}:${finding.line}  ${finding.message}${finding.comment ? `  ${finding.comment}` : ''}`;

export const main = (args, { log = console.log, error = console.error } = {}) => {
  const repo = repoRoot();
  const options = args.filter((arg) => arg.startsWith('--'));
  if (options.length > 0) {
    error(`check-comments takes file names only, no options: ${options.join(' ')}`);
    return 2;
  }
  const scope =
    args.length > 0
      ? args
          .map((file) => path.relative(repo, path.resolve(file)).split(path.sep).join('/'))
          .filter((file) => covered(file) && existsSync(path.join(repo, file)))
      : tracked(repo);
  let count = 0;
  for (const file of scope)
    for (const finding of findings(file, readFileSync(path.join(repo, file), 'utf8'))) {
      error(show(file, finding));
      count++;
    }
  if (count > 0) {
    error(`\n${count} comments in ${scope.length} files: no prose comment is allowed.`);
    return 1;
  }
  log(`comments: ${scope.length} files, none with a prose comment.`);
  return 0;
};

if (process.argv[1] === fileURLToPath(import.meta.url))
  process.exitCode = main(process.argv.slice(2));
