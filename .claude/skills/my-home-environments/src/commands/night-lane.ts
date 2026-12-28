import { appendFile, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { last, type parseOptions } from '../args';
import type { GhRunner } from '../client/gh';
import { jsonOf } from '../client/json';
import { CheckError, type Io, type Result, UsageError } from '../exit';
import type { Lane } from '../night/decide';
import { BURN_IN_FILE, type BurnInConfig, burnInConfig } from '../night/burn-in';
import { FindingsConfig } from '../night/findings';

export const NIGHT_SCRIPTS = path.resolve(import.meta.dirname, '../../scripts');

export interface NightDeps {
  readonly env: NodeJS.ProcessEnv;
  readonly gh: GhRunner;
  readonly live: () => Promise<{ commit: string; release: string } | null>;
  readonly sleep: (ms: number) => Promise<void>;
  readonly now: () => Date;
  readonly scripts?: string;
}

export async function write(file: string | undefined, text: string, io: Io): Promise<void> {
  if (file) await appendFile(file, text);
  else io.out(text);
}

export function needed(options: ReturnType<typeof parseOptions>, name: string): string {
  const value = last(options, name);
  if (!value) throw new UsageError(`--${name} is needed`);
  return value;
}

export async function findingsConfig(run: NightDeps): Promise<FindingsConfig> {
  const file = path.join(run.scripts ?? NIGHT_SCRIPTS, 'night-findings.json');
  const config = jsonOf(FindingsConfig, await readFile(file, 'utf8').catch(() => ''));
  if (!config) throw new CheckError('scripts/night-findings.json does not give limitDays');
  return config;
}

export async function burnInOf(run: NightDeps): Promise<BurnInConfig> {
  const file = path.join(run.scripts ?? NIGHT_SCRIPTS, BURN_IN_FILE);
  const config = burnInConfig(jsonOf(z.unknown(), await readFile(file, 'utf8').catch(() => '')));
  if (!config) throw new CheckError(`scripts/${BURN_IN_FILE} is no burn-in list`);
  return config;
}

export async function told(run: NightDeps, lane: Lane, out: string, io: Io): Promise<Result> {
  await writeFile(out, `${JSON.stringify(lane)}\n`);
  await write(run.env.GITHUB_OUTPUT, `result=${lane.result}\n`, io);
  if (lane.result === 'not-counted') {
    io.out(
      `::warning::${lane.lane}: not counted, ${lane.cause}. Not run again: the next night judges it.\n`,
    );
    if (run.env.GITHUB_STEP_SUMMARY)
      await appendFile(
        run.env.GITHUB_STEP_SUMMARY,
        `### ${lane.lane}: the night does not count it\n\n${lane.cause}. This says nothing about the app and is no pass; it is not run again.\n`,
      );
  }
  if (lane.result === 'found')
    io.out(`::notice::${lane.lane}: found ${lane.found ?? 0}. ${lane.cause}\n`);
  if (lane.result === 'fail') io.out(`::error::${lane.lane}: ${lane.cause}\n`);
  return lane.result === 'fail' ? 'error' : 'ok';
}
