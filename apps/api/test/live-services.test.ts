import { describe, expect, it, vi } from 'vitest';
import { answers, servicePings } from '../src/live/services';

const reply = (status: number) =>
  vi.fn(async (_url: string, _init?: RequestInit) => new Response('x', { status }));

describe('the service pings', () => {
  it('pass on a 2xx answer and fail on any other', async () => {
    const ok = reply(200);
    await expect(answers('http://web.test/commit.txt', ok as never)()).resolves.toBeUndefined();
    expect(ok).toHaveBeenCalledWith('http://web.test/commit.txt', expect.anything());
    await expect(answers('http://masks.test/health', reply(503) as never)()).rejects.toThrow(
      'answered 503',
    );
  });

  it('probe the api and the database always, the others only when the api has their address', async () => {
    const database = { ping: vi.fn(async () => {}) };
    const none = {
      environment: 'staging',
      database,
      webUrl: undefined,
      renderUrl: undefined,
      masksUrl: undefined,
    } as const;
    expect(Object.keys(servicePings(none))).toEqual(['api', 'database']);
    const send = reply(200);
    const all = servicePings({
      ...none,
      webUrl: 'http://web.test',
      renderUrl: 'http://render.test',
      masksUrl: 'http://masks.test',
      fetch: send as never,
    });
    expect(Object.keys(all)).toEqual(['api', 'database', 'web', 'render', 'masks']);
    for (const ping of Object.values(all)) await ping();
    expect(database.ping).toHaveBeenCalledOnce();
    expect(send.mock.calls.map(([url]) => url)).toEqual([
      'http://web.test/commit.txt',
      'http://render.test/health',
      'http://masks.test/health',
    ]);
  });
});
