import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, readFileSync, readlinkSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const LIMITS = { lines: 100, words: 1000 };

export const measure = (text) => ({
  lines: text.split('\n').length - (text.endsWith('\n') ? 1 : 0),
  words: text.split(/\s+/).filter((word) => word !== '').length,
});

export const problems = (repo) => {
  const found = [];
  const agents = path.join(repo, 'AGENTS.md');
  if (!existsSync(agents)) return ['AGENTS.md is missing at the repository root.'];
  const size = measure(readFileSync(agents, 'utf8'));
  for (const unit of ['lines', 'words'])
    if (size[unit] > LIMITS[unit])
      found.push(
        `AGENTS.md has ${size[unit]} ${unit}, more than ${LIMITS[unit]}: keep one short line per rule; ` +
          'move what one task needs to its doc in docs/ or its skill in .claude/skills/, ' +
          'and replace a rule a check can enforce with that check.',
      );
  const claude = path.join(repo, 'CLAUDE.md');
  const link =
    existsSync(claude) && lstatSync(claude).isSymbolicLink() ? readlinkSync(claude) : null;
  if (link !== 'AGENTS.md')
    found.push(
      'CLAUDE.md must be a symlink to AGENTS.md: rm CLAUDE.md && ln -s AGENTS.md CLAUDE.md',
    );
  return found;
};

export const main = ({ error = console.error, log = console.log } = {}) => {
  const repo = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
  const found = problems(repo);
  for (const problem of found) error(problem);
  if (found.length > 0) return 1;
  const size = measure(readFileSync(path.join(repo, 'AGENTS.md'), 'utf8'));
  log(`AGENTS.md: ${size.lines}/${LIMITS.lines} lines, ${size.words}/${LIMITS.words} words.`);
  return 0;
};

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = main();
