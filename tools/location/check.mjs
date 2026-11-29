import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findings } from './patterns.mjs';

const RULE =
  "the house's location is never written in the repository or on GitHub: remove it. A model position in metres is fine";

const git = (repo, args) =>
  execFileSync('git', args, { cwd: repo, encoding: 'utf8', maxBuffer: 1 << 28 });

export const addedLines = (diff) => {
  const lines = [];
  let file = '';
  let line = 0;
  for (const text of diff.split('\n')) {
    if (text.startsWith('+++ ')) file = text.replace(/^\+\+\+ (?:b\/)?/, '');
    else if (text.startsWith('@@')) line = Number(text.match(/\+(\d+)/)[1]);
    else if (text.startsWith('+')) lines.push({ where: `${file}:${line++}`, text: text.slice(1) });
    else if (text.startsWith(' ')) line++;
  }
  return lines;
};

export const scan = (lines) =>
  lines.flatMap(({ where, text }) => findings(text).map((kind) => `${where}  ${kind}: ${RULE}.`));

const diffOf = (repo, range) =>
  addedLines(git(repo, ['diff', '--no-color', '--no-ext-diff', '-U0', ...range]));

const tracked = (repo) =>
  git(repo, ['ls-files', '-z'])
    .split('\0')
    .filter(Boolean)
    .flatMap((file) => {
      const bytes = readFileSync(path.join(repo, file));
      if (bytes.includes(0)) return [];
      return bytes
        .toString('utf8')
        .split('\n')
        .map((text, index) => ({ where: `${file}:${index + 1}`, text }));
    });

export const linesFor = (repo, args, env = process.env) => {
  const [mode, ...rest] = args;
  if (mode === '--diff' && rest.length === 2) return diffOf(repo, [`${rest[0]}...${rest[1]}`]);
  if (mode === '--staged') return diffOf(repo, ['--cached']);
  if (mode === '--all' && rest.length === 0) return tracked(repo);
  if (mode === '--env' && rest.length > 0)
    return rest.flatMap((name) =>
      (env[name] ?? '').split('\n').map((text, index) => ({ where: `${name}:${index + 1}`, text })),
    );
  return undefined;
};

export const main = (
  args,
  { error = console.error, log = console.log, env = process.env } = {},
) => {
  const repo = git(process.cwd(), ['rev-parse', '--show-toplevel']).trim();
  const lines = linesFor(repo, args, env);
  if (lines === undefined) {
    error('usage: check.mjs --diff <base> <head> | --staged | --all | --env <NAME>...');
    return 2;
  }
  const found = scan(lines);
  for (const line of found) error(line);
  if (found.length > 0) return 1;
  log(`location: ${lines.length} lines, no coordinates, map links or tile paths.`);
  return 0;
};

if (process.argv[1] === fileURLToPath(import.meta.url))
  process.exitCode = main(process.argv.slice(2));
