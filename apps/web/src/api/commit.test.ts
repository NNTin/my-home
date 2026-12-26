// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { deployedCommit } from './index';

const src = fileURLToPath(new URL('..', import.meta.url));

const sources = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) return sources(file);
    return /\.tsx?$/.test(entry.name) && !/\.test\./.test(entry.name) ? [file] : [];
  });

const answers = (body: unknown) =>
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify(body))),
  );

describe('the commit the app was built from', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('is what the API says of itself', async () => {
    answers({ status: 'ok', uptime: 1, commit: 'abc1234' });
    expect(await deployedCommit()).toBe('abc1234');
    expect(fetch).toHaveBeenCalledWith('/api/health/live', {});
  });

  it('is unknown when the API names none, answers something else or cannot be reached', async () => {
    answers({ status: 'ok', uptime: 1, commit: null });
    expect(await deployedCommit()).toBeUndefined();
    answers({ status: 'ok', uptime: 1, commit: 7 });
    expect(await deployedCommit()).toBeUndefined();
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    expect(await deployedCommit()).toBeUndefined();
  });

  it('is asked with the signal of who asks', async () => {
    answers({ status: 'ok', uptime: 1, commit: 'abc1234' });
    const signal = AbortSignal.timeout(60_000);
    await deployedCommit(signal);
    expect(fetch).toHaveBeenCalledWith('/api/health/live', { signal });
  });

  it('is read by the API client alone: the schema of the answer is in its chunk, not in one of its own', () => {
    const readers = sources(src)
      .filter((file) => /\bLiveResponse\b/.test(readFileSync(file, 'utf8')))
      .map((file) => path.relative(src, file).split(path.sep).join('/'));
    expect(readers).toEqual(['api/index.ts']);
  });
});
