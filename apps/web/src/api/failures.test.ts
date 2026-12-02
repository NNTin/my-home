import { afterEach, describe, expect, it, vi } from 'vitest';
import { failureOf, placementsApi } from './index';
import { session, watchSession } from './session';

const answer = (status: number, body: unknown) =>
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      typeof body === 'string'
        ? new Response(body, { status })
        : new Response(JSON.stringify(body), {
            status,
            headers: { 'content-type': 'application/json' },
          }),
    ),
  );

const failure = async () => {
  try {
    await placementsApi.restore('mock-home', 'bed-1');
  } catch (err) {
    return failureOf(err);
  }
  throw new Error('the request did not fail');
};

const url = 'POST /api/homes/mock-home/placements/bed-1/restore';

const listed = async () => {
  try {
    await placementsApi.list('mock-home');
  } catch {
    return;
  }
};

describe('a failed request has one meaning', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('reads the kind the api names', async () => {
    answer(409, {
      statusCode: 409,
      error: 'Conflict',
      message: 'Version 1 is stale',
      kind: 'conflict',
      currentVersion: 2,
      conflicts: ['version'],
    });
    expect(await failure()).toEqual({
      kind: 'conflict',
      message: `${url} failed: Version 1 is stale`,
      currentVersion: 2,
      conflicts: ['version'],
    });

    answer(404, { statusCode: 404, error: 'Not Found', message: 'No such bed', kind: 'gone' });
    expect(await failure()).toEqual({ kind: 'gone', message: `${url} failed: No such bed` });

    answer(422, {
      statusCode: 422,
      error: 'Unprocessable Entity',
      message: 'Too wide',
      issues: [
        { path: 'params', message: 'Too wide' },
        { path: 'params', message: 'Too tall' },
      ],
      kind: 'refused',
      reason: 'unfit',
    });
    expect(await failure()).toEqual({
      kind: 'refused',
      reason: 'unfit',
      message: `${url} failed: Too wide`,
      issues: ['Too wide', 'Too tall'],
    });
  });

  it('reads the body of the previous api by its status', async () => {
    answer(409, {
      statusCode: 409,
      error: 'Conflict',
      message: 'Version 1 is stale',
      currentVersion: 2,
      conflicts: ['version'],
    });
    expect(await failure()).toMatchObject({
      kind: 'conflict',
      currentVersion: 2,
      conflicts: ['version'],
    });

    answer(409, { statusCode: 409, error: 'Conflict', message: 'not in the trash' });
    expect(await failure()).toEqual({
      kind: 'conflict',
      message: `${url} failed: not in the trash`,
      conflicts: [],
    });

    answer(404, { statusCode: 404, error: 'Not Found', message: 'No such bed' });
    expect(await failure()).toMatchObject({ kind: 'gone' });

    answer(422, { statusCode: 422, error: 'Unprocessable Entity', message: 'Too wide' });
    expect(await failure()).toMatchObject({
      kind: 'refused',
      reason: 'unfit',
      issues: ['Too wide'],
    });

    answer(400, { statusCode: 400, error: 'Bad Request', message: 'Invalid request body' });
    expect(await failure()).toMatchObject({ kind: 'refused', reason: 'invalid' });
  });

  it('retries what is no answer of the api', async () => {
    answer(500, { statusCode: 500, error: 'Internal Server Error', message: 'down' });
    expect(await failure()).toEqual({ kind: 'offline', message: `${url} failed: down` });

    answer(502, '<html>Bad Gateway</html>');
    expect(await failure()).toEqual({ kind: 'offline', message: `${url} failed: 502` });

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('Failed to fetch');
      }),
    );
    expect(await failure()).toEqual({ kind: 'offline', message: 'Failed to fetch' });
  });

  it('refuses a 4xx that is no answer of the api, without issues', async () => {
    answer(413, '<html>Request Entity Too Large</html>');
    expect(await failure()).toEqual({
      kind: 'refused',
      reason: 'too-large',
      message: `${url} failed: 413`,
      issues: [],
    });
  });

  it('calls anything that is no failed request offline', () => {
    expect(failureOf('boom')).toEqual({ kind: 'offline', message: 'boom' });
  });

  it('reads a redirect to the sign-on as signed out, and asks nothing more until signed in again', async () => {
    watchSession();
    const redirected = vi.fn(async () => ({ type: 'opaqueredirect', ok: false, status: 0 }));
    vi.stubGlobal('fetch', redirected);
    expect(await failure()).toEqual({
      kind: 'signed-out',
      message: `${url} failed: the sign-in has expired: sign in again`,
    });
    expect(redirected).toHaveBeenCalledWith(
      '/api/homes/mock-home/placements/bed-1/restore',
      expect.objectContaining({ redirect: 'manual' }),
    );
    expect(session.signedOut).toBe(true);
    expect(document.documentElement.getAttribute('data-app-session')).toBe('signed-out');

    await expect(placementsApi.list('mock-home')).rejects.toMatchObject({
      failure: { kind: 'signed-out' },
    });
    expect(redirected).toHaveBeenCalledOnce();

    const resumed = vi.fn();
    session.whenSignedIn(resumed);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{}', { status: 200 })),
    );
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.waitFor(() => expect(session.signedOut).toBe(false));
    expect(resumed).toHaveBeenCalledOnce();
    expect(document.documentElement.getAttribute('data-app-session')).toBe('signed-in');
  });

  it('links the manifest only while a sign-in was confirmed since the page was last shown', async () => {
    watchSession();
    const manifest = () => document.querySelector('link[rel=manifest]');
    expect(manifest()).toBeNull();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{"items":[]}', { status: 200 })),
    );
    await listed();
    expect(manifest()).toMatchObject({ crossOrigin: 'use-credentials' });
    expect(manifest()?.getAttribute('href')).toBe('/manifest.webmanifest');

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ type: 'opaqueredirect', ok: false, status: 0 })),
    );
    await listed();
    expect(manifest()).toBeNull();
  });
});
