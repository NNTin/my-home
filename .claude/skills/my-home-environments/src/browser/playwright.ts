import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { heavy, type Spawn } from '../client/tool';
import { CheckError } from '../exit';

export const SKILLS_PACKAGE = path.resolve(import.meta.dirname, '../../..');

export function workspacePlaywright(): string | null {
  try {
    return createRequire(path.join(SKILLS_PACKAGE, 'package.json')).resolve('playwright');
  } catch {
    return null;
  }
}

const CHROMIUM_PRESENT =
  'process.exit(require("fs").existsSync(require("playwright").chromium.executablePath()) ? 0 : 1)';

export interface PlaywrightDeps {
  readonly spawn: Spawn;
  readonly warn: (message: string) => void;
  readonly env: NodeJS.ProcessEnv;
  readonly resolve?: () => string | null;
}

async function inSkills(deps: PlaywrightDeps, command: readonly string[]): Promise<number> {
  const [program = '', ...args] = command;
  return deps.spawn(
    'sh',
    ['-c', 'cd "$0" && exec "$@" 1>&2', SKILLS_PACKAGE, program, ...args],
    deps.env,
  );
}

export async function ensurePlaywright(deps: PlaywrightDeps): Promise<void> {
  const resolved = (deps.resolve ?? workspacePlaywright)();
  if (!resolved || !existsSync(resolved))
    throw new CheckError(
      'the playwright package is not installed: run `pnpm install --filter @my-home/skills...` in the repository',
    );
  if ((await inSkills(deps, ['node', '-e', CHROMIUM_PRESENT])) !== 0) {
    deps.warn('installing Chromium for the workspace playwright into ~/.cache/ms-playwright');
    const code = await inSkills(
      deps,
      heavy(['node_modules/.bin/playwright', 'install', 'chromium'], deps.env),
    );
    if (code !== 0) throw new CheckError(`installing Chromium failed (exit ${code})`);
  }
}
