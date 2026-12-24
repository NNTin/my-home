import { spawn } from 'node:child_process';
import { accessSync, constants as fs, createWriteStream } from 'node:fs';
import { constants } from 'node:os';
import path from 'node:path';
import { Writable } from 'node:stream';
import { StringDecoder } from 'node:string_decoder';
import { CheckError } from '../exit';

export type ToolResult = { readonly code: number } | { readonly missing: string };

export type Tool = (
  command: string,
  args: readonly string[],
  out: { readonly stdout: Writable; readonly stderr: Writable },
) => Promise<ToolResult>;

export const runTool: Tool = (command, args, out) =>
  new Promise((resolve) => {
    const child = spawn(command, [...args], { stdio: ['ignore', 'pipe', 'pipe'] });
    child.stdout.pipe(out.stdout, { end: false });
    child.stderr.pipe(out.stderr, { end: false });
    child.on('error', (error) => {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') resolve({ missing: command });
      else resolve({ code: 1 });
    });
    child.on('close', (code) => resolve({ code: code ?? 1 }));
  });

export function textSink(write: (text: string) => void): Writable {
  return new WritableText(write);
}

class WritableText extends Writable {
  private readonly sink: (text: string) => void;

  constructor(sink: (text: string) => void) {
    super();
    this.sink = sink;
  }

  override _write(chunk: Buffer, _encoding: BufferEncoding, done: () => void): void {
    this.sink(chunk.toString());
    done();
  }
}

export type Spawn = (
  command: string,
  args: readonly string[],
  env: NodeJS.ProcessEnv,
) => Promise<number>;

function codeOf(code: number | null, signal: NodeJS.Signals | null): number {
  return code ?? 128 + (signal ? (constants.signals[signal] ?? 0) : 0);
}

export const spawnInherit: Spawn = (command, args, env) =>
  new Promise((resolve, reject) => {
    const child = spawn(command, [...args], { stdio: 'inherit', env });
    child.on('error', (error) => reject(new CheckError(`cannot run ${command}: ${error.message}`)));
    child.on('close', (code, signal) => resolve(codeOf(code, signal)));
  });

export type SpawnToFile = (
  command: string,
  args: readonly string[],
  env: NodeJS.ProcessEnv,
  log: string,
  errorLog?: string,
  live?: (text: string) => void,
) => Promise<number>;

export const spawnToFile: SpawnToFile = (command, args, env, log, errorLog, live) =>
  new Promise((resolve, reject) => {
    const file = createWriteStream(log, { flags: 'a' });
    const errors = errorLog ? createWriteStream(errorLog, { flags: 'a' }) : file;
    const child = spawn(command, [...args], { stdio: ['ignore', 'pipe', 'pipe'], env });
    child.stdout.pipe(file, { end: false });
    child.stderr.pipe(errors, { end: false });
    if (live)
      for (const stream of [child.stdout, child.stderr]) {
        const decoder = new StringDecoder('utf8');
        stream.on('data', (chunk: Buffer) => live(decoder.write(chunk)));
      }
    const done = (then: () => void) => {
      if (errors === file) file.end(then);
      else errors.end(() => file.end(then));
    };
    child.on('error', (error) =>
      done(() => reject(new CheckError(`cannot run ${command}: ${error.message}`))),
    );
    child.on('close', (code, signal) => done(() => resolve(codeOf(code, signal))));
  });

export function locate(command: string, env: NodeJS.ProcessEnv = process.env): string | null {
  for (const dir of (env.PATH ?? '').split(path.delimiter)) {
    const file = path.join(dir, command);
    try {
      accessSync(file, fs.X_OK);
      return file;
    } catch {
      continue;
    }
  }
  return null;
}

export function onPath(command: string, env: NodeJS.ProcessEnv = process.env): boolean {
  return locate(command, env) !== null;
}

export function heavy(command: readonly string[], env: NodeJS.ProcessEnv = process.env): string[] {
  return onPath('ao-heavy', env) && env.AO_HEAVY_ACTIVE !== '1'
    ? ['ao-heavy', ...command]
    : [...command];
}

export async function capture(
  tool: Tool,
  command: string,
  args: readonly string[],
): Promise<{ code: number; stdout: string } | { missing: string }> {
  let stdout = '';
  const result = await tool(command, args, {
    stdout: textSink((text) => (stdout += text)),
    stderr: textSink(() => {}),
  });
  return 'missing' in result ? result : { code: result.code, stdout };
}
