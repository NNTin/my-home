import { afterEach, describe, expect, it, vi } from 'vitest';
import * as api from './index';

const WHOLE_HOME = /^\/api\/homes(\/import|\/[^/?]+)?(\?.*)?$/;

describe('the api module', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('has no method that writes a whole home', async () => {
    const requests: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        requests.push(`${init?.method ?? 'GET'} ${url}`);
        return new Response('{}', { status: 500 });
      }),
    );
    class RecordingXhr {
      upload = {};
      open(method: string, url: string) {
        requests.push(`${method} ${url}`);
      }
      send() {}
    }
    vi.stubGlobal('XMLHttpRequest', RecordingXhr);

    const call = async (method: unknown) => {
      if (typeof method !== 'function') return;
      try {
        await (method as (...args: unknown[]) => unknown)('home-1', 'row-1', {}, () => undefined);
      } catch {
        return;
      }
    };
    const calls: Promise<void>[] = [];
    for (const [name, exported] of Object.entries(api)) {
      if (name === 'ApiRequestError') continue;
      if (typeof exported === 'function') calls.push(call(exported));
      else if (exported && typeof exported === 'object') {
        for (const method of Object.values(exported)) calls.push(call(method));
      }
    }
    await Promise.all(calls);

    const writes = requests.filter((request) => !request.startsWith('GET '));
    expect(requests.length).toBeGreaterThan(30);
    expect(writes.length).toBeGreaterThan(15);
    expect(
      writes.filter((request) => WHOLE_HOME.test(request.slice(request.indexOf(' ') + 1))),
    ).toEqual([]);
  });
});
