import { afterEach, describe, expect, it, vi } from 'vitest';
import { failureOf, fetchHome, fetchHomes, request } from './index';
import { homeSummary } from '../test/fakeApi';
import { sessionAnswered } from './session';

const LIST = { items: [homeSummary('home', 'Home')] };
const answer = (body: unknown, init?: ResponseInit) =>
  Promise.resolve(new Response(JSON.stringify(body), init));
const anything = { parse: (value: unknown) => value };

async function refusal(run: () => Promise<unknown>): Promise<unknown> {
  try {
    await run();
  } catch (err) {
    return err;
  }
  throw new Error('it was not refused');
}

type Early = NonNullable<(typeof window)['__myHomeEarly']>;
declare global {
  interface Window {
    __myHomeEarly?: {
      homes?: Promise<Response> | undefined;
      home?: Promise<{ url: string; response: Promise<Response> } | undefined> | undefined;
    };
  }
}

function early(started: Early) {
  window.__myHomeEarly = started;
  const fetch = vi.fn((url: string) => answer({ from: 'the app', url }));
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

describe('the answers asked for before the app ran', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    delete window.__myHomeEarly;
    sessionAnswered(true);
  });

  it('are taken over once, validated like any answer, and asked again after that', async () => {
    const fetch = early({ homes: answer(LIST) });
    expect(await fetchHomes()).toEqual(LIST);
    expect(fetch).not.toHaveBeenCalled();
    await expect(fetchHomes()).rejects.toThrow();
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('refuse an answer of the wrong shape like any other', async () => {
    early({ homes: answer({ items: 'none' }) });
    await expect(fetchHomes()).rejects.toThrow();
  });

  it('give the home that was started, and ask for another one', async () => {
    const started = { url: '/api/homes/home', response: answer({ from: 'early' }) };
    const fetch = early({ home: Promise.resolve(started) });
    expect(await request('GET', '/api/homes/other', anything)).toEqual({
      from: 'the app',
      url: '/api/homes/other',
    });
    expect(fetch).toHaveBeenCalledTimes(1);
    window.__myHomeEarly = { home: Promise.resolve(started) };
    expect(await request('GET', '/api/homes/home', anything)).toEqual({ from: 'early' });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('are left alone by a request that is no plain read of them', async () => {
    const homes = answer(LIST);
    const fetch = early({ homes, home: Promise.resolve(undefined) });
    await request('GET', '/api/homes', anything, { headers: { 'if-none-match': 'x' } });
    await request('GET', '/api/homes/home/placements', anything);
    await request('POST', '/api/homes', anything);
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(window.__myHomeEarly?.homes).toBe(homes);
  });

  it('fall back to a request of the app when the early one failed or started no home', async () => {
    const failed = Promise.reject<Response>(new Error('offline'));
    const fetch = early({ homes: failed, home: Promise.resolve(undefined) });
    expect(await request('GET', '/api/homes', anything)).toMatchObject({ from: 'the app' });
    expect(await request('GET', '/api/homes/home', anything)).toMatchObject({ from: 'the app' });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('say signed out when the sign-on answered the early request, and an error as it is', async () => {
    const redirect = Object.defineProperty(new Response(null), 'type', { value: 'opaqueredirect' });
    early({ homes: Promise.resolve(redirect) });
    expect(failureOf(await refusal(() => fetchHomes())).kind).toBe('signed-out');
    sessionAnswered(true);
    early({
      home: Promise.resolve({
        url: '/api/homes/gone',
        response: answer({ message: 'no such home' }, { status: 404 }),
      }),
    });
    expect(failureOf(await refusal(() => fetchHome('gone'))).kind).toBe('gone');
  });

  it('drop the early home once the early list did not succeed, so no stale answer is replayed later', async () => {
    const redirect = () =>
      Object.defineProperties(new Response(null), {
        type: { value: 'opaqueredirect' },
        ok: { value: false },
      });
    const stale = (response: Promise<Response>) =>
      Promise.resolve({ url: '/api/homes/home', response });
    const unsuccessful: [string, () => Promise<Response>][] = [
      ['the sign-on answered', () => Promise.resolve(redirect())],
      ['an error answered', () => answer({ message: 'no origin' }, { status: 530 })],
      ['nothing answered', () => Promise.reject<Response>(new Error('offline'))],
    ];
    for (const [what, homes] of unsuccessful) {
      const fetch = early({ homes: homes(), home: stale(Promise.resolve(redirect())) });
      await refusal(() => fetchHomes());
      sessionAnswered(true);
      fetch.mockClear();
      expect(await request('GET', '/api/homes/home', anything), what).toEqual({
        from: 'the app',
        url: '/api/homes/home',
      });
      expect(fetch, what).toHaveBeenCalledTimes(1);
    }
  });

  it('keep the early home when the early list succeeded', async () => {
    const fetch = early({
      homes: answer(LIST),
      home: Promise.resolve({ url: '/api/homes/home', response: answer({ from: 'early' }) }),
    });
    await fetchHomes();
    expect(await request('GET', '/api/homes/home', anything)).toEqual({ from: 'early' });
    expect(fetch).not.toHaveBeenCalled();
  });
});
