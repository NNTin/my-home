import { existsSync, readFileSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { z } from 'zod';
import { SKILLS_PACKAGE } from '../../../my-home-environments/src/browser/playwright';
import { jsonOf } from '../../../my-home-environments/src/client/json';
import { download } from '../../../my-home-environments/src/client/public';
import {
  capture,
  heavy,
  locate,
  onPath,
  runTool,
  type Tool,
} from '../../../my-home-environments/src/client/tool';
import { CheckError, type Command, UsageError } from '../../../my-home-environments/src/exit';

const USAGE = `tools.sh check | install

check: reports the tools this skill uses and exits 1 when a required one is missing. Required: jq, python3,
  ImageMagick (convert, identify) and a TrueType font for grid labels. Optional: node with
  the skills package's Playwright (overlay-shots.sh), and a numpy + OpenCV venv (line detection, PnP) in
  MY_HOME_PHOTO_TOOLS (default ~/.cache/my-home-photo-tools/venv-cv).
install: creates that venv user-wide, outside the repository, without sudo. The NUC's python3 has no pip or
  ensurepip, so it bootstraps pip with get-pip.py. Heavy steps run in ao-heavy. Idempotent.`;

export interface ToolsDeps {
  readonly tool: Tool;
  readonly env: NodeJS.ProcessEnv;
  readonly fetch: typeof globalThis.fetch;
}

export function processToolsDeps(): ToolsDeps {
  return { tool: runTool, env: process.env, fetch: globalThis.fetch };
}

export function toolsDir(env: NodeJS.ProcessEnv): string {
  return (
    env.MY_HOME_PHOTO_TOOLS_DIR ||
    path.join(
      env.XDG_CACHE_HOME || path.join(env.HOME || homedir(), '.cache'),
      'my-home-photo-tools',
    )
  );
}

export function venvOf(env: NodeJS.ProcessEnv): string {
  return env.MY_HOME_PHOTO_TOOLS || path.join(toolsDir(env), 'venv-cv');
}

const VERSIONS = 'import numpy, cv2; print("numpy", numpy.__version__, "opencv", cv2.__version__)';
const DEFAULT_FONT = '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf';

async function check(deps: ToolsDeps, out: (text: string) => void): Promise<boolean> {
  let missing = false;
  for (const tool of ['jq', 'python3', 'convert', 'identify']) {
    const found = locate(tool, deps.env);
    if (found) out(`ok        ${tool.padEnd(10)} ${found}\n`);
    else {
      out(`MISSING   ${tool} (required)\n`);
      missing = true;
    }
  }
  const matched = await capture(deps.tool, 'fc-match', ['-f', '%{file}', 'Liberation Sans:bold']);
  let font = 'stdout' in matched && matched.code === 0 ? matched.stdout : '';
  if (!font || !existsSync(font)) font = DEFAULT_FONT;
  if (existsSync(font)) out(`ok        ${'font'.padEnd(10)} ${font}\n`);
  else {
    out('MISSING   a TrueType font for grid labels (set MY_HOME_GRID_FONT)\n');
    missing = true;
  }
  const playwright = path.join(SKILLS_PACKAGE, 'node_modules/playwright/package.json');
  if (onPath('node', deps.env) && existsSync(playwright)) {
    const version = jsonOf(z.object({ version: z.string() }), readFileSync(playwright, 'utf8'));
    out(
      `ok        ${'playwright'.padEnd(10)} ${SKILLS_PACKAGE} (playwright ${version?.version ?? '?'})\n`,
    );
  } else {
    out(
      'optional  playwright not installed: pnpm install --filter @my-home/skills..., then my-home-environments/scripts/screenshot.sh --check\n',
    );
  }
  const python = path.join(venvOf(deps.env), 'bin/python');
  const versions = existsSync(python)
    ? await capture(deps.tool, python, ['-I', '-c', VERSIONS])
    : { missing: python };
  if ('stdout' in versions && versions.code === 0) {
    out(`ok        ${'opencv'.padEnd(10)} ${venvOf(deps.env)} (${versions.stdout.trim()})\n`);
  } else {
    out('optional  numpy + OpenCV venv not installed: tools.sh install\n');
  }
  return !missing;
}

async function install(deps: ToolsDeps, out: (text: string) => void): Promise<void> {
  if (!locate('python3', deps.env)) throw new CheckError('python3 is required');
  const dir = toolsDir(deps.env);
  const venv = venvOf(deps.env);
  const python = path.join(venv, 'bin/python');
  await mkdir(path.join(dir, 'dl'), { recursive: true });
  const step = async (command: readonly string[]) => {
    const [program = '', ...args] = command;
    const result = await capture(deps.tool, program, args);
    if ('missing' in result) throw new CheckError(`missing dependency: ${result.missing}`);
    if (result.code !== 0)
      throw new CheckError(`${command.join(' ')} failed (exit ${result.code})`);
    return result.stdout;
  };
  if (!existsSync(python)) await step(['python3', '-m', 'venv', '--without-pip', venv]);
  const pip = await capture(deps.tool, python, ['-I', '-m', 'pip', '--version']);
  if (!('stdout' in pip) || pip.code !== 0) {
    const getPip = path.join(dir, 'dl/get-pip.py');
    await download(deps.fetch, 'https://bootstrap.pypa.io/get-pip.py', getPip);
    await step(heavy([python, '-I', getPip, '-q'], deps.env));
  }
  await step(
    heavy(
      [python, '-I', '-m', 'pip', 'install', '-q', '--upgrade', 'numpy', 'opencv-python-headless'],
      deps.env,
    ),
  );
  out(await step([python, '-I', '-c', VERSIONS]));
}

export function tools(deps: () => ToolsDeps = processToolsDeps): Command {
  return {
    name: 'tools.sh',
    usage: USAGE,
    async main(args, io) {
      const [command, ...rest] = args;
      if (rest.length) throw new UsageError('one command');
      if (command === 'check') return (await check(deps(), io.out)) ? 'ok' : 'error';
      if (command === 'install') {
        await install(deps(), io.out);
        return 'ok';
      }
      throw new UsageError('check or install');
    },
  };
}
