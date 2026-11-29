import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MESSAGE, cssFindings } from './colour.mjs';
import { scrollbarFindings } from './scrollbars.mjs';

export const SCOPE = /^apps\/web\/src\/.*\.css$/;

export const check = (repo) => {
  const files = execFileSync('git', ['ls-files', '-z'], { cwd: repo, encoding: 'utf8' })
    .split('\0')
    .filter((file) => SCOPE.test(file) && existsSync(path.join(repo, file)));
  const theme = 'apps/web/src/styles.css';
  const problems = files.flatMap((file) => {
    const css = readFileSync(path.join(repo, file), 'utf8');
    return [
      ...cssFindings(css).map(({ line, property }) => `${line}  ${property}: ${MESSAGE}`),
      ...scrollbarFindings(css, file === theme),
    ].map((problem) => `${file}:${problem}`);
  });
  if (!files.includes(theme)) problems.push(`${theme}: missing shared HUD scrollbar stylesheet`);
  return { files: files.length, problems };
};

export const main = ({ error = console.error, log = console.log } = {}) => {
  const repo = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
  const { files, problems } = check(repo);
  for (const problem of problems) error(problem);
  if (problems.length > 0) return 1;
  log(`HUD CSS: ${files} stylesheets use shared colours and scrollbar styles.`);
  return 0;
};

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = main();
