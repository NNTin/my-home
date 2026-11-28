import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const FILES = ['src/catalog/golden.test.ts', 'src/catalog/shapes.test.ts'];

export const command = (args) => {
  if (args.length > 0)
    throw new Error(
      `pnpm goldens:update takes no arguments (got: ${args.join(' ')}): it updates ${FILES.join(' and ')}, ` +
        'with -u last. Run other tests with pnpm --filter @my-home/web exec vitest run <files>.',
    );
  return ['pnpm', ['--filter', '@my-home/web', 'exec', 'vitest', 'run', ...FILES, '-u']];
};

export const main = (args, { error = console.error, spawn = spawnSync } = {}) => {
  let program;
  try {
    program = command(args);
  } catch (refused) {
    error(refused.message);
    return 2;
  }
  return spawn(program[0], program[1], { stdio: 'inherit' }).status ?? 1;
};

if (process.argv[1] === fileURLToPath(import.meta.url))
  process.exitCode = main(process.argv.slice(2));
