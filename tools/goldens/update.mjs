import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const FILES = ['src/catalog/golden.test.ts', 'src/catalog/shapes.test.ts'];
export const API_FILES = ['test/mcp.test.ts', 'test/mcp-app.test.ts', 'test/plan-drawing.test.ts'];

const refuse = (args) => {
  if (args.length > 0)
    throw new Error(
      `pnpm goldens:update takes no arguments (got: ${args.join(' ')}): it updates ${[...FILES, ...API_FILES].join(', ')}, ` +
        'with -u last. Run other tests with pnpm --filter @my-home/web exec vitest run <files>.',
    );
};

export const command = (args) => {
  refuse(args);
  return ['pnpm', ['--filter', '@my-home/web', 'exec', 'vitest', 'run', ...FILES, '-u']];
};

export const commands = (args) => [
  command(args),
  ['pnpm', ['--filter', '@my-home/api', 'exec', 'vitest', 'run', ...API_FILES, '-u']],
];

export const main = (args, { error = console.error, spawn = spawnSync } = {}) => {
  let programs;
  try {
    programs = commands(args);
  } catch (refused) {
    error(refused.message);
    return 2;
  }
  for (const [program, programArgs] of programs) {
    const status = spawn(program, programArgs, { stdio: 'inherit' }).status ?? 1;
    if (status !== 0) return status;
  }
  return 0;
};

if (process.argv[1] === fileURLToPath(import.meta.url))
  process.exitCode = main(process.argv.slice(2));
