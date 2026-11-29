import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const FOLDER = 'apps/api/drizzle';

const drizzleGenerate = (repo) =>
  spawnSync('pnpm', ['--filter', '@my-home/api', 'exec', 'drizzle-kit', 'generate'], {
    cwd: repo,
    encoding: 'utf8',
  });

export const pending = (repo) =>
  execFileSync('git', ['status', '--porcelain', '--untracked-files=all', '--', FOLDER], {
    cwd: repo,
    encoding: 'utf8',
  })
    .split('\n')
    .filter(Boolean)
    .map((line) => line.slice(3));

export const main = ({
  error = console.error,
  log = console.log,
  generate = drizzleGenerate,
  repo = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim(),
} = {}) => {
  const before = pending(repo);
  if (before.length > 0) {
    error(`${FOLDER} has changes already, so the check cannot tell: ${before.join(', ')}`);
    return 2;
  }
  const result = generate(repo);
  if (result.status !== 0) {
    error(`drizzle-kit generate failed:\n${result.stdout ?? ''}${result.stderr ?? ''}`);
    return 2;
  }
  const after = pending(repo);
  if (after.length > 0) {
    for (const file of after) error(`${file}  written by drizzle-kit generate`);
    error(
      '\napps/api/src/db/schema.ts has changed without its migration: run pnpm db:generate and commit what it writes in apps/api/drizzle/.',
    );
    return 1;
  }
  log('migrations: apps/api/drizzle matches apps/api/src/db/schema.ts.');
  return 0;
};

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = main();
