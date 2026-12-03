import { spawn } from 'node:child_process';
import { createReadStream } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { CheckError } from '../exit';
import { type Failure, isLoginRedirect, type SiteClient } from './site';

export const UNSUPPORTED_CURL_ARGS = [
  '-L',
  '--location',
  '--location-trusted',
  '-f',
  '--fail',
  '--fail-with-body',
  '-o',
  '--output',
  '-D',
  '--dump-header',
  '-w',
  '--write-out',
] as const;

export interface HeaderDump {
  readonly status: number | null;
  readonly location: string | null;
}

export function parseHeaderDump(text: string): HeaderDump {
  let status: number | null = null;
  let location: string | null = null;
  for (const raw of text.split('\n')) {
    const line = raw.replace(/\r$/, '');
    const statusLine = /^HTTP\/\S+\s+(\d{3})/.exec(line);
    if (statusLine) {
      status = Number(statusLine[1]);
      location = null;
      continue;
    }
    const header = /^location:\s*(\S+)/i.exec(line);
    if (header?.[1]) location = header[1];
  }
  return { status, location };
}

export interface CurlAnswer {
  readonly kind: 'response';
  readonly status: number;
  readonly location: string | null;
  readonly bodyFile: string;
}

function curl(args: readonly string[], headerFile: string, seconds: number): Promise<number> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      'curl',
      ['-sS', '--max-time', String(seconds), '-H', `@${headerFile}`, ...args],
      { stdio: 'inherit' },
    );
    child.on('error', (error) =>
      reject(
        (error as NodeJS.ErrnoException).code === 'ENOENT'
          ? new CheckError('missing dependency: curl')
          : error,
      ),
    );
    child.on('close', (code) => resolve(code ?? 1));
  });
}

export async function curlThroughSite(
  client: SiteClient,
  pathname: string,
  extra: readonly string[],
  seconds: number,
  use: (answer: CurlAnswer) => Promise<void>,
): Promise<CurlAnswer | Failure> {
  const dir = await mkdtemp(path.join(tmpdir(), 'site-curl-'));
  try {
    const url = `${client.site.base}/${pathname.replace(/^\//, '')}`;
    const headers = path.join(dir, 'headers');
    const bodyFile = path.join(dir, 'body');
    const auth = path.join(dir, 'auth');
    const answer = await client.withToken(
      async (token): Promise<CurlAnswer | Failure> => {
        await writeFile(auth, `Authorization: Bearer ${token}\n`, { mode: 0o600 });
        const code = await curl(
          ['-D', headers, '-o', bodyFile, ...extra, url],
          auth,
          seconds,
        ).finally(() => rm(auth, { force: true }));
        if (code !== 0) {
          return {
            kind: 'unreachable',
            message: `request to ${client.site.host} failed (curl exit ${code})`,
          };
        }
        const dump = parseHeaderDump(await readFile(headers, 'utf8').catch(() => ''));
        if (dump.status === null) {
          return { kind: 'unreachable', message: `no HTTP status from ${client.site.host}` };
        }
        return { kind: 'response', status: dump.status, location: dump.location, bodyFile };
      },
      (result) => isLoginRedirect(result.status, result.location),
    );
    if (answer.kind === 'response') await use(answer);
    return answer;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export async function copyFileTo(file: string, out: Writable): Promise<void> {
  await pipeline(createReadStream(file), out, { end: false }).catch((error: unknown) => {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  });
}
