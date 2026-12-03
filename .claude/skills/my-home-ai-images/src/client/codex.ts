import { spawn } from 'node:child_process';
import { accessSync, constants, createWriteStream, readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { CheckError } from '../../../my-home-environments/src/exit';
import { AccountLimits } from '../limits';
import { UUID } from '../rules';

export interface Exec {
  readonly bin: string;
  readonly cwd: string;
  readonly args: readonly string[];
  readonly stdin: string;
  readonly timeoutSeconds: number;
  readonly events: string;
  readonly stderr: string;
}

export function codexExec(exec: Exec): Promise<number> {
  return new Promise((resolve) => {
    const events = createWriteStream(exec.events);
    const stderr = createWriteStream(exec.stderr);
    const child = spawn(exec.bin, [...exec.args], {
      cwd: exec.cwd,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGTERM');
    }, exec.timeoutSeconds * 1000);
    child.stdout.pipe(events);
    child.stderr.pipe(stderr);
    child.on('error', () => {
      clearTimeout(timer);
      events.end();
      stderr.end(() => resolve(127));
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      events.end();
      stderr.end(() => resolve(timedOut ? 124 : (code ?? 1)));
    });
    child.stdin.on('error', () => {});
    child.stdin.end(`${exec.stdin}\n`);
  });
}

const PROBE = [
  '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"clientInfo":{"name":"my-home-ai-images","version":"1"}}}',
  '{"jsonrpc":"2.0","method":"initialized"}',
  '{"jsonrpc":"2.0","id":2,"method":"account/rateLimits/read"}',
];

export function accountLimits(bin: string, timeoutSeconds: number): Promise<AccountLimits | null> {
  return new Promise((resolve) => {
    let done = false;
    const child = spawn(bin, ['app-server'], { stdio: ['pipe', 'pipe', 'ignore'] });
    const finish = (value: AccountLimits | null) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      child.kill('SIGTERM');
      resolve(value);
    };
    const timer = setTimeout(() => finish(null), timeoutSeconds * 1000);
    child.on('error', () => finish(null));
    child.on('close', () => finish(null));
    child.stdin.on('error', () => {});
    child.stdin.write(`${PROBE.join('\n')}\n`);
    createInterface({ input: child.stdout }).on('line', (line) => {
      let message: unknown;
      try {
        message = JSON.parse(line);
      } catch {
        return;
      }
      const answer = message as { id?: unknown; result?: unknown };
      if (answer.id !== 2 || !answer.result || typeof answer.result !== 'object') return;
      const parsed = AccountLimits.safeParse(answer.result);
      finish(parsed.success ? parsed.data : null);
    });
  });
}

export function codexVersion(bin: string): Promise<string> {
  return new Promise((resolve) => {
    let out = '';
    const child = spawn(bin, ['--version'], { stdio: ['ignore', 'pipe', 'ignore'] });
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => (out += chunk));
    child.on('error', () => resolve(''));
    child.on('close', () => resolve(out.split('\n')[0] ?? ''));
  });
}

export interface Lock {
  readonly release: () => void;
}

export function lock(file: string, waitSeconds: number): Promise<Lock> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      'flock',
      ['-w', String(waitSeconds), file, 'sh', '-c', 'echo locked; exec cat >/dev/null'],
      {
        stdio: ['pipe', 'pipe', 'ignore'],
      },
    );
    let held = false;
    child.on('error', (error) =>
      reject(new CheckError(`cannot take the lock ${file}: ${error.message}`)),
    );
    child.on('close', () => {
      if (!held)
        reject(
          new CheckError(`another Codex image call held the lock for more than ${waitSeconds} s`),
        );
    });
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
      if (held || !chunk.includes('locked')) return;
      held = true;
      resolve({ release: () => child.stdin.end() });
    });
  });
}

function isExecutable(file: string): boolean {
  try {
    accessSync(file, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

export function newId(source: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const done = (uuid: string) => {
      const trimmed = uuid.trim();
      if (!UUID.test(trimmed)) reject(new CheckError(`no uuid from ${source}`));
      else resolve(`ai-${trimmed}`);
    };
    const executable = isExecutable(source);
    if (!executable) {
      try {
        done(readFileSync(source, 'utf8'));
      } catch {
        reject(new CheckError(`no uuid from ${source}`));
      }
      return;
    }
    let out = '';
    const child = spawn(source, [], { stdio: ['ignore', 'pipe', 'ignore'] });
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => (out += chunk));
    child.on('error', () => reject(new CheckError(`no uuid from ${source}`)));
    child.on('close', () => done(out));
  });
}
