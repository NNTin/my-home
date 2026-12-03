import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { GhRunner } from './client/gh';
import { type ClientDeps, settingsOf } from './client/site';
import type { Io } from './exit';
import { Writable } from 'node:stream';

export interface Reply {
  readonly status: number;
  readonly body?: unknown;
  readonly location?: string;
  readonly headers?: Record<string, string>;
}

export type Route = (url: string, init: RequestInit | undefined) => Reply | 'network-error';

export interface FakeFetch {
  readonly fetch: typeof fetch;
  readonly calls: { url: string; auth: string | null; method: string }[];
}

export function fakeFetch(route: Route): FakeFetch {
  const calls: FakeFetch['calls'] = [];
  const fetch = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = String(input);
    const headers = new Headers(init?.headers);
    calls.push({ url, auth: headers.get('authorization'), method: init?.method ?? 'GET' });
    const reply = route(url, init);
    if (reply === 'network-error') throw new TypeError('fetch failed');
    const body =
      reply.body === undefined
        ? ''
        : typeof reply.body === 'string'
          ? reply.body
          : JSON.stringify(reply.body);
    return new Response([204, 304].includes(reply.status) ? null : body, {
      status: reply.status,
      headers: { ...reply.headers, ...(reply.location ? { location: reply.location } : {}) },
    });
  };
  return { fetch: fetch as typeof globalThis.fetch, calls };
}

export const NOW = Date.parse('2026-12-03T12:00:00Z');

export function clientDeps(
  fetch: typeof globalThis.fetch,
  overrides: Partial<ClientDeps> = {},
): ClientDeps & { warnings: string[]; slept: number[] } {
  const warnings: string[] = [];
  const slept: number[] = [];
  const cacheDir = mkdtempSync(path.join(tmpdir(), 'skills-test-'));
  return {
    fetch,
    now: () => NOW,
    sleep: async (ms) => {
      slept.push(ms);
    },
    warn: (message) => warnings.push(message),
    githubToken: async () => 'ghp_testtoken0000000000',
    settings: { ...settingsOf({}), cacheDir },
    ...overrides,
    warnings,
    slept,
  };
}

export const BOT = { status: 200, body: { login: 'nntin-bot' } } as const;

export function siteToken(token = 'site-token-1', expiresIn = 3600): Reply {
  return { status: 200, body: { access_token: token, expires_in: expiresIn, host: 'x' } };
}

export interface FakeGh {
  readonly gh: GhRunner;
  readonly calls: string[][];
}

export function fakeGh(answer: (args: readonly string[]) => unknown): FakeGh {
  const calls: string[][] = [];
  const gh: GhRunner = async (args) => {
    calls.push([...args]);
    const value = answer(args);
    if (value instanceof Error) return { ok: false, message: value.message };
    return { ok: true, stdout: typeof value === 'string' ? value : JSON.stringify(value) };
  };
  return { gh, calls };
}

export interface CapturedIo extends Io {
  readonly output: () => string;
  readonly errors: () => string;
}

export function captureIo(): CapturedIo {
  let out = '';
  let err = '';
  const stdout = new Writable({
    write(chunk: Buffer, _encoding, done) {
      out += chunk.toString();
      done();
    },
  });
  return {
    out: (text) => (out += text),
    err: (text) => (err += text),
    stdout,
    output: () => out,
    errors: () => err,
  };
}
