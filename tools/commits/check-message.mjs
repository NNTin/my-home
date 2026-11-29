import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const TYPES = [
  'build',
  'chore',
  'ci',
  'docs',
  'feat',
  'fix',
  'perf',
  'refactor',
  'revert',
  'style',
  'test',
];
const CONVENTIONAL = new RegExp(
  String.raw`^(?:${TYPES.join('|')})(?:\([a-z0-9][\w./,-]*\))?!?: \S`,
);
const GIT_MADE = /^(?:Merge |fixup! |squash! |amend! |Revert ")/;

export const problem = (line, { gitMade = false } = {}) => {
  if (gitMade && GIT_MADE.test(line)) return undefined;
  if (CONVENTIONAL.test(line)) return undefined;
  return `"${line}" is not a conventional commit message: <type>(<scope>): <what it does>, with a type of ${TYPES.join(', ')}; for example "fix(api): refuse an empty home name"`;
};

const firstLine = (text) =>
  (text ?? '')
    .split('\n')
    .find((line) => line.trim() !== '' && !line.startsWith('#'))
    ?.trim() ?? '';

export const main = (args, { error = console.error, log = console.log } = {}) => {
  const [mode, file] = args;
  let found;
  if (mode === '--event' && file) {
    const title = JSON.parse(readFileSync(file, 'utf8')).pull_request?.title ?? '';
    found = problem(title.trim());
    if (found)
      found = `the pull request's title ${found}. Its squash merge uses the title as the commit message.`;
  } else if (mode === '--file' && file) {
    found = problem(firstLine(readFileSync(file, 'utf8')), { gitMade: true });
  } else {
    error('usage: check-message.mjs --event <event.json> | --file <commit message file>');
    return 2;
  }
  if (found) {
    error(found);
    return 1;
  }
  log('commit message: conventional.');
  return 0;
};

if (process.argv[1] === fileURLToPath(import.meta.url))
  process.exitCode = main(process.argv.slice(2));
