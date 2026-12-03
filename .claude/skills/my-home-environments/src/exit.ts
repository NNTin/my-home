import type { Writable } from 'node:stream';
import { redact } from './redact';

export const EXIT = {
  ok: 0,
  error: 1,
  usage: 2,
  refused: 3,
  broken: 4,
  differs: 5,
  rejected: 6,
  login: 7,
  http: 22,
  later: 75,
} as const;

export type Outcome = keyof typeof EXIT;

export type Result = Outcome | { readonly code: number };

export const EXIT_MEANING: Record<Outcome, string> = {
  ok: 'done: the thing checked is fine',
  error:
    'the check could not run (a crash, a missing tool, a refused token, an unexpected answer): no answer about the environment',
  usage: 'wrong arguments',
  refused: 'the command declined to act',
  broken:
    'what was checked is bad: the environment is broken, or a generated image failed its check (and was deleted)',
  differs: 'what was compared differs',
  rejected:
    'what was checked was rejected: it changed under the check, or breaks a rule (a seed that fails the geometry check)',
  login: 'the edge asks for a login',
  http: 'the request was refused: HTTP 400 or more, or a tool error',
  later: 'blocked or capped for now: try again later',
};

export class UsageError extends Error {}

export class CheckError extends Error {}

export class HttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export interface Io {
  readonly out: (text: string) => void;
  readonly err: (text: string) => void;
  readonly stdout: Writable;
}

export interface Command {
  readonly name: string;
  readonly usage: string;
  readonly main: (args: readonly string[], io: Io) => Promise<Result>;
}

export function exitCode(result: Result): number {
  return typeof result === 'string' ? EXIT[result] : result.code;
}

export function outcomeOfError(error: unknown): Outcome {
  if (error instanceof UsageError) return 'usage';
  return error instanceof HttpError ? 'http' : 'error';
}

const processIo: Io = {
  out: (text) => process.stdout.write(text),
  err: (text) => process.stderr.write(text),
  stdout: process.stdout,
};

export async function execute(
  command: Command,
  args: readonly string[],
  io: Io = processIo,
): Promise<number> {
  if (args[0] === '--help') {
    io.out(`${command.usage}\n`);
    return EXIT.ok;
  }
  try {
    return exitCode(await command.main(args, io));
  } catch (error) {
    const outcome = outcomeOfError(error);
    const message = error instanceof Error ? error.message : String(error);
    io.err(`${command.name}: ${redact(message)}\n`);
    if (outcome === 'usage') io.err(`${command.usage}\n`);
    return exitCode(outcome);
  }
}

export function run(command: Command): void {
  void execute(command, process.argv.slice(2)).then((code) => {
    process.exitCode = code;
  });
}
