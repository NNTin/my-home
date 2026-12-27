import { bootstrapUrl } from '@my-home/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { failureOf, fetchBootstrap, request } from './index';
import { homeSummary } from '../test/fakeApi';
import { sessionAnswered } from './session';

const FIRST = { homes: [homeSummary('home', 'Home')] };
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

declare global {
  interface Window {
    __myHomeEarly?: { url: string; response?: Promise<Response> | undefined };
  }
}

function early(homeId: string | null, response: Promise<Response>) {
  window.__myHomeEarly = { url: bootstrapUrl(homeId), response };
  const fetch = vi.fn((url: string) => answer({ from: 'the app', url }));
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

describe('the bootstrap asked for before the app ran', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    delete window.__myHomeEarly;
    sessionAnswered(true);
  });

  it('is taken over once, validated like any answer, and asked again after that', async () => {
    const fetch = early(null, answer(FIRST));
    expect(await fetchBootstrap(null)).toEqual(FIRST);
    expect(fetch).not.toHaveBeenCalled();
    await expect(fetchBootstrap(null)).rejects.toThrow();
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('is validated once the catalogue it checks the types against is in', async () => {
    const body = new Response(JSON.stringify({ homes: 'none' }));
    const read = vi.spyOn(body, 'json');
    early(null, Promise.resolve(body));
    let settled = false;
    let resolve = () => {};
    const catalogue = new Promise<void>((done) => (resolve = done));
    const refused = refusal(async () => {
      try {
        await fetchBootstrap(null, { catalogue });
      } finally {
        settled = true;
      }
    });
    await vi.waitFor(() => expect(read).toHaveBeenCalled());
    await read.mock.results[0]?.value;
    for (let turn = 0; turn < 10; turn++) await Promise.resolve();
    expect(settled).toBe(false);
    resolve();
    expect(await refused).toBeInstanceOf(Error);
    expect(settled).toBe(true);
  });

  it('refuses an answer of the wrong shape like any other', async () => {
    early(null, answer({ homes: 'none' }));
    await expect(fetchBootstrap(null)).rejects.toThrow();
  });

  it('is the answer for the home it was started for only', async () => {
    const fetch = early('home', answer({ from: 'early' }));
    expect(await request('GET', bootstrapUrl('home'), anything)).toEqual({ from: 'early' });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('is dropped when the app opens another home, so no stale answer is given later', async () => {
    const fetch = early('home', answer({ from: 'early' }));
    expect(await request('GET', bootstrapUrl('other'), anything)).toMatchObject({
      from: 'the app',
    });
    expect(await request('GET', bootstrapUrl('home'), anything)).toMatchObject({
      from: 'the app',
    });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('is left alone by a request that is no plain read of it', async () => {
    const started = answer(FIRST);
    const fetch = early(null, started);
    await request('GET', bootstrapUrl(null), anything, { headers: { 'if-none-match': 'x' } });
    await request('GET', '/api/homes', anything);
    await request('POST', bootstrapUrl(null), anything);
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(window.__myHomeEarly?.response).toBe(started);
  });

  it('falls back to a request of the app when the early one failed', async () => {
    const fetch = early(null, Promise.reject<Response>(new Error('offline')));
    expect(await request('GET', bootstrapUrl(null), anything)).toMatchObject({ from: 'the app' });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('says signed out when the sign-on answered it, once, and an error as it is', async () => {
    const redirect = Object.defineProperty(new Response(null), 'type', { value: 'opaqueredirect' });
    const fetch = early(null, Promise.resolve(redirect));
    expect(failureOf(await refusal(() => fetchBootstrap(null))).kind).toBe('signed-out');
    sessionAnswered(true);
    expect(await request('GET', bootstrapUrl(null), anything)).toMatchObject({ from: 'the app' });
    expect(fetch).toHaveBeenCalledTimes(1);
    early('gone', answer({ message: 'no such home' }, { status: 404 }));
    expect(failureOf(await refusal(() => fetchBootstrap('gone'))).kind).toBe('gone');
  });
});
