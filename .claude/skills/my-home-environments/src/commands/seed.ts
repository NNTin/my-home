import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { HomeSeed, SeedSyncReport } from '@my-home/shared';
import { has, last, parseOptions } from '../args';
import { parseAnswer, pretty } from '../client/api';
import { runTool, textSink, type Tool, type ToolResult } from '../client/tool';
import { parseEnvironment } from '../environment';
import { CheckError, type Command, type Outcome, UsageError } from '../exit';
import { type Connect, connector } from './context';

const USAGE = `seed.sh <staging|production|preview> <command> [options]

The home's seed (docs/deployment.md § The seed comes from git): its placements with their params, the opening
overrides and the notes, in the canonical format of data/homes/<home>.seed.json. Git is authoritative: every
deploy makes the environment match the seed of the deployed commit, so an edit in the app or by an agent is a
draft until it is exported into a pull request.

  export                  the environment's state as a seed file, on stdout:
                          seed.sh staging export > data/homes/home.seed.json
                          then checks its geometry against data/homes/<home>.json (docs/furniture.md § The
                          geometry check) and prints the issues on stderr; exit 6 when a placement is refused,
                          1 when the check cannot run (pnpm and the installed workspace). --unchecked
                          leaves the check out, for a reader that only compares the text (staging-checks.sh)
  diff [--file PATH]      the drift between git (default data/homes/<home>.seed.json) and the environment, as a
                          unified diff ("-" git, "+" environment); exit 0 none, 5 drift
  import [--file PATH]    applies a seed to the environment now (history by "seed"), as the next deploy would;
                          needs --allow-write (the owner's real data). The deploy after it applies git's seed again.

--home ID (default: the first home). Run from the repository root.
Exits 0 done, 1 when it could not be done, 2 on usage errors and a refused import, 5 drift, 6 a refused
placement, 22 when the api answers HTTP >= 400.`;

const OPTIONS = {
  'allow-write': 'flag',
  unchecked: 'flag',
  home: 'value',
  file: 'value',
} as const;

export function diffOutcome(result: ToolResult): Outcome {
  if ('missing' in result) throw new CheckError(`missing dependency: ${result.missing}`);
  if (result.code === 0) return 'ok';
  if (result.code === 1) return 'differs';
  throw new CheckError(`diff failed (exit ${result.code})`);
}

export function checkOutcome(result: ToolResult): Outcome {
  if ('missing' in result) {
    throw new CheckError(
      `geometry not checked: ${result.missing} is not installed here (export --unchecked leaves the check out)`,
    );
  }
  return result.code === 0 ? 'ok' : 'rejected';
}

export interface SeedDeps {
  readonly connect: Connect;
  readonly tool: Tool;
  readonly seedCheck: string | undefined;
  readonly cwd: string;
}

export function processSeedDeps(): SeedDeps {
  return {
    connect: connector(),
    tool: runTool,
    seedCheck: process.env.SEED_CHECK || undefined,
    cwd: process.cwd(),
  };
}

export function seed(deps: () => SeedDeps = processSeedDeps): Command {
  return {
    name: 'seed.sh',
    usage: USAGE,
    async main(args, io) {
      const [envArg, ...rest] = args;
      const options = parseOptions(rest, OPTIONS);
      if (options.positionals.length !== 1) throw new UsageError('one command is needed');
      const command = options.positionals[0];
      if (command !== 'export' && command !== 'diff' && command !== 'import') {
        throw new UsageError(`unknown command '${command}'`);
      }
      const site = parseEnvironment(envArg, ['staging', 'production', 'preview']);
      if (command === 'import' && !has(options, 'allow-write')) {
        throw new UsageError(
          `import overwrites the ${site.env} environment's placements, overrides and notes: refused. Add --allow-write only when the owner asked for it`,
        );
      }
      const { connect, tool, seedCheck, cwd } = deps();
      const api = connect(site, { 'X-My-Home-Actor': 'agent' });
      const home = last(options, 'home') ?? (await api.defaultHome());
      const file = last(options, 'file') ?? `data/homes/${home}.seed.json`;
      const seedPath = `/api/homes/${home}/seed`;
      const errors = textSink(io.err);
      const out = { stdout: io.stdout, stderr: errors };

      if (command === 'import') {
        const text = await readFile(path.resolve(cwd, file), 'utf8').catch(() => {
          throw new CheckError(
            `no seed file ${file} (run from the repository root, or pass --file)`,
          );
        });
        parseAnswer(file, text, HomeSeed);
        io.out(pretty((await api.json(SeedSyncReport, 'PUT', seedPath, { text })).text));
        return 'ok';
      }

      if (command === 'diff' && !existsSync(path.resolve(cwd, file))) {
        throw new CheckError(`no seed file ${file} (run from the repository root, or pass --file)`);
      }
      const current = await api.get(HomeSeed, seedPath);
      const dir = await mkdtemp(path.join(tmpdir(), 'seed-'));
      try {
        const exported = path.join(dir, 'seed.json');
        await writeFile(exported, current.text);

        if (command === 'diff') {
          const outcome = diffOutcome(
            await tool(
              'diff',
              [
                '-u',
                '--label',
                `git: ${file}`,
                '--label',
                `${site.env}: ${seedPath}`,
                path.resolve(cwd, file),
                exported,
              ],
              out,
            ),
          );
          io.err(
            outcome === 'ok'
              ? `no drift: ${site.env} matches ${file}\n`
              : `drift: ${site.env} differs from ${file} (- git, + ${site.env})\n`,
          );
          return outcome;
        }

        io.out(current.text);
        if (has(options, 'unchecked')) return 'ok';
        const model = `data/homes/${home}.json`;
        if (!existsSync(path.resolve(cwd, model))) {
          io.err(`geometry not checked: no ${model} here (run from the repository root)\n`);
          return 'ok';
        }
        const checkArgs = ['--seed', exported, '--home', path.resolve(cwd, model)];
        const errOnly = { stdout: errors, stderr: errors };
        const outcome = checkOutcome(
          seedCheck
            ? await tool(seedCheck, checkArgs, errOnly)
            : await tool('pnpm', ['--silent', 'check:seed', ...checkArgs], errOnly),
        );
        if (outcome === 'rejected') {
          io.err(
            `the seed of ${site.env} did not pass the geometry check: move the placements there and export again\n`,
          );
        }
        return outcome;
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    },
  };
}
