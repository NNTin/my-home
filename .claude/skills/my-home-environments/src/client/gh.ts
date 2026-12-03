import { spawn } from 'node:child_process';
import type { z } from 'zod';
import { CheckError } from '../exit';

export type GhResult =
  { readonly ok: true; readonly stdout: string } | { readonly ok: false; readonly message: string };

export type GhRunner = (args: readonly string[], input?: string) => Promise<GhResult>;

export const ghRun: GhRunner = (args, input) =>
  new Promise((resolve) => {
    const child = spawn('gh', [...args], { stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => (stdout += chunk));
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => (stderr += chunk));
    child.on('error', (error) => resolve({ ok: false, message: `gh: ${error.message}` }));
    child.on('close', (code) => {
      if (code === 0) resolve({ ok: true, stdout });
      else
        resolve({
          ok: false,
          message: `gh ${args.slice(0, 2).join(' ')}: ${stderr.trim() || `exit ${code}`}`,
        });
    });
    child.stdin.end(input ?? '');
  });

export function describeIssues(error: z.ZodError): string {
  return error.issues
    .slice(0, 3)
    .map((issue) => `${issue.path.length ? issue.path.join('.') : '(root)'}: ${issue.message}`)
    .join('; ');
}

export class UnexpectedOutput extends CheckError {}

export function parseOutput<T>(what: string, text: string, schema: z.ZodType<T>): T {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new UnexpectedOutput(`${what} returned no JSON: ${text.slice(0, 120)}`);
  }
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    throw new UnexpectedOutput(
      `${what} returned an unexpected shape: ${describeIssues(parsed.error)}`,
    );
  }
  return parsed.data;
}

export type GhJson<T> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly message: string };

export async function ghJson<T>(
  runner: GhRunner,
  args: readonly string[],
  schema: z.ZodType<T>,
): Promise<GhJson<T>> {
  const result = await runner(args);
  if (!result.ok) return result;
  return {
    ok: true,
    value: parseOutput(`gh ${args.slice(0, 2).join(' ')}`, result.stdout, schema),
  };
}
