import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { z } from 'zod';
import { heavy, type Spawn } from '../client/tool';
import { CheckError } from '../exit';

export const PLAYWRIGHT_VERSION = '1.65.1';

export function playwrightDir(env: NodeJS.ProcessEnv = process.env): string {
  return (
    env.MY_HOME_PLAYWRIGHT_DIR ||
    path.join(
      env.XDG_CACHE_HOME || path.join(env.HOME || homedir(), '.cache'),
      'my-home-environments/playwright',
    )
  );
}

const PackageVersion = z.object({ version: z.string() });

export function installedVersion(dir: string): string | null {
  const file = path.join(dir, 'node_modules/playwright/package.json');
  if (!existsSync(file)) return null;
  const parsed = PackageVersion.safeParse(JSON.parse(readFileSync(file, 'utf8')));
  return parsed.success ? parsed.data.version : null;
}

const CHROMIUM_PRESENT =
  'process.exit(require("fs").existsSync(require("playwright").chromium.executablePath()) ? 0 : 1)';

export interface PlaywrightDeps {
  readonly spawn: Spawn;
  readonly warn: (message: string) => void;
  readonly env: NodeJS.ProcessEnv;
}

async function inDir(
  deps: PlaywrightDeps,
  dir: string,
  command: readonly string[],
): Promise<number> {
  const [program = '', ...args] = command;
  return deps.spawn('sh', ['-c', 'cd "$0" && exec "$@" 1>&2', dir, program, ...args], deps.env);
}

export async function ensurePlaywright(deps: PlaywrightDeps): Promise<string> {
  const dir = playwrightDir(deps.env);
  const installed = installedVersion(dir);
  if (installed !== PLAYWRIGHT_VERSION) {
    deps.warn(
      `installing playwright ${PLAYWRIGHT_VERSION} into ${dir} (found: ${installed ?? 'none'})`,
    );
    mkdirSync(dir, { recursive: true });
    const pkg = path.join(dir, 'package.json');
    if (!existsSync(pkg)) writeFileSync(pkg, '{ "private": true }\n');
    const code = await inDir(
      deps,
      dir,
      heavy(
        [
          'npm',
          'install',
          '--save-exact',
          '--no-audit',
          '--no-fund',
          `playwright@${PLAYWRIGHT_VERSION}`,
        ],
        deps.env,
      ),
    );
    if (code !== 0)
      throw new CheckError(`installing playwright ${PLAYWRIGHT_VERSION} failed (exit ${code})`);
  }
  if ((await inDir(deps, dir, ['node', '-e', CHROMIUM_PRESENT])) !== 0) {
    deps.warn(
      `installing Chromium for playwright ${PLAYWRIGHT_VERSION} into ~/.cache/ms-playwright`,
    );
    const code = await inDir(
      deps,
      dir,
      heavy(['node_modules/.bin/playwright', 'install', 'chromium'], deps.env),
    );
    if (code !== 0) throw new CheckError(`installing Chromium failed (exit ${code})`);
  }
  return dir;
}
