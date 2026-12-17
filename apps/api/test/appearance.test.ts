import { ApiError, Gone, HomeId, Refused } from '@my-home/shared';
import {
  Appearance,
  MASKS_LIMITS,
  MASKS_STATUS_PATH,
  MasksStatus,
  type AppearanceRequest,
} from '@my-home/shared/masks';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { HttpProblem } from '../src/core/errors';
import { homeStore } from '../src/db/homes';
import { purgeHome } from '../src/db/purge';
import { readHomeFile } from '../src/db/seed';
import { masksClient, MASKS_SAYS } from '../src/masks/client';
import { pace } from '../src/masks/pace';
import { mockHomeFile } from './fixtures';
import { createTestApp, injector } from './helpers';

const crop = {
  category: 'pet',
  box: [0.1, 0.1, 0.8, 0.8],
  jpeg: Buffer.from('a crop of a cat').toString('base64'),
} satisfies AppearanceRequest;
const appearance = {
  mask: {
    model: 'edgetam',
    width: 256,
    height: 256,
    png: Buffer.from('its mask').toString('base64'),
    coverage: 0.4,
    confidence: 0.9,
  },
  vector: { model: 'dinov2-small-int8', values: [0.123456, -0.654321] },
} satisfies Appearance;
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const problem = (kind: string) => ({ kind, message: 'a crop of a cat' });

const failureOf = async (asked: Promise<unknown>) => {
  const error: unknown = await asked.then(
    () => undefined,
    (thrown: unknown) => thrown,
  );
  if (!(error instanceof HttpProblem)) throw new Error('no failure of the api', { cause: error });
  return { status: error.statusCode, message: error.body.message };
};

describe('the client of the mask service', () => {
  it('sends the crop and gives back the checked answer', async () => {
    const send = vi.fn<typeof fetch>(async () => json(200, appearance));
    const failed = vi.fn();
    const ask = masksClient({ url: 'http://masks:3200', fetch: send, failed });
    expect(await ask(crop)).toEqual(appearance);
    expect(
      send.mock.calls.map(([url, init]) => [url, JSON.parse(String(init?.body)) as unknown]),
    ).toEqual([['http://masks:3200/appearance', crop]]);
    expect(failed).not.toHaveBeenCalled();
  });

  it.each([
    ['busy', 503, 503, MASKS_SAYS.busy, []],
    ['starting', 503, 503, MASKS_SAYS.starting, []],
    ['invalid', 400, 400, MASKS_SAYS.invalid, []],
    ['failed', 500, 503, MASKS_SAYS.failed, ['HTTP 500']],
    ['a new kind', 418, 503, MASKS_SAYS.failed, ['HTTP 418']],
  ])('answers the problem "%s" in words of its own', async (kind, sent, status, message, told) => {
    const why: string[] = [];
    const ask = masksClient({
      url: 'http://masks:3200',
      fetch: async () => json(sent, problem(kind)),
      failed: (line) => why.push(line),
    });
    expect(await failureOf(ask(crop))).toEqual({ status, message });
    expect(why).toEqual(told);
  });

  it('gives up on a service that is away, slow or answers something else', async () => {
    const away = Object.assign(new TypeError('fetch failed'), {
      cause: Object.assign(new Error('connect'), { code: 'ECONNREFUSED' }),
    });
    const never: typeof fetch = (_url, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(init.signal?.reason as Error));
      });
    for (const [send, told] of [
      [async () => Promise.reject(away), 'TypeError ECONNREFUSED'],
      [never, 'TimeoutError'],
      [async () => new Response('<html>'), 'SyntaxError'],
      [async () => json(200, { mask: {} }), 'an answer that is no mask and vector'],
    ] satisfies [typeof fetch, string][]) {
      const why: string[] = [];
      const ask = masksClient({
        url: 'http://masks:3200',
        fetch: send,
        timeoutMs: 20,
        failed: (line) => why.push(line),
      });
      expect(await failureOf(ask(crop))).toEqual({ status: 503, message: MASKS_SAYS.failed });
      expect(why).toEqual([told]);
    }
  });

  it('tells a lasting failure once, and again after the service had answered', async () => {
    const why: string[] = [];
    let up = false;
    const ask = masksClient({
      url: 'http://masks:3200',
      fetch: async () => (up ? json(200, appearance) : json(500, problem('failed'))),
      failed: (line) => why.push(line),
    });
    await failureOf(ask(crop));
    await failureOf(ask(crop));
    expect(why).toHaveLength(1);
    up = true;
    await ask(crop);
    up = false;
    await failureOf(ask(crop));
    expect(why).toHaveLength(2);
  });
});

describe('the pace of the crops', () => {
  it('lets a caller have one running and the next only after the distance', async () => {
    let now = 0;
    const inTurn = pace(() => now);
    let finish = () => {};
    const first = inTurn('alice', () => new Promise<void>((resolve) => (finish = resolve)));
    now = 10 * MASKS_LIMITS.leastApartMs;
    expect((await failureOf(inTurn('alice', async () => 'a second'))).status).toBe(429);
    expect(await inTurn('bob', async () => 'of bob')).toBe('of bob');
    finish();
    await first;
    expect(await inTurn('alice', async () => 'the next')).toBe('the next');
    now += MASKS_LIMITS.leastApartMs - 1;
    expect((await failureOf(inTurn('alice', async () => 'too soon'))).status).toBe(429);
    now += 1;
    expect(await inTurn('alice', async () => 'in time')).toBe('in time');
  });

  it('gives the turn back when the crop failed', async () => {
    let now = 0;
    const inTurn = pace(() => now);
    await expect(inTurn('alice', () => Promise.reject(new Error('down')))).rejects.toThrow('down');
    now += MASKS_LIMITS.leastApartMs;
    expect(await inTurn('alice', async () => 'again')).toBe('again');
  });
});

describe('POST /api/homes/:id/pets/appearance', () => {
  const homeId = HomeId.parse('appearance-test');
  const url = `/api/homes/${homeId}/pets/appearance`;
  const lines: string[] = [];
  const asked: unknown[] = [];
  let serve: () => Promise<Response>;
  let ctx: Awaited<ReturnType<typeof createTestApp>>;
  let person = 0;
  const post = (body: unknown, to = url) =>
    injector(ctx)('POST', to, body, { 'x-authentik-username': `person-${person}` });

  beforeAll(async () => {
    vi.stubGlobal('fetch', (to: string, init: RequestInit) => {
      asked.push([to, JSON.parse(String(init.body))]);
      return serve();
    });
    ctx = await createTestApp(
      { MASKS_URL: 'http://masks:3200/' },
      {},
      { write: (line) => void lines.push(line) },
    );
    await homeStore(ctx.database.db).insert({ ...(await readHomeFile(mockHomeFile)), id: homeId });
  });
  beforeEach(() => {
    person += 1;
    asked.length = 0;
    serve = async () => json(200, appearance);
  });
  afterAll(async () => {
    try {
      await purgeHome(ctx.database.db, homeId);
    } finally {
      await ctx.app.close();
      vi.unstubAllGlobals();
    }
  });

  it('passes the crop on and answers the mask and the vector, which nobody may store', async () => {
    const res = await post(crop);
    expect(res.statusCode, res.body).toBe(200);
    expect(Appearance.parse(res.json())).toEqual(appearance);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(asked).toEqual([['http://masks:3200/appearance', crop]]);
  });

  it('says inference is on, without asking the service', async () => {
    const res = await injector(ctx)('GET', MASKS_STATUS_PATH);
    expect(res.statusCode, res.body).toBe(200);
    expect(MasksStatus.parse(res.json())).toEqual({ inference: 'on' });
    expect(asked).toEqual([]);
  });

  it('never asks the service about anything but a pet, or with too large a crop', async () => {
    const person = await post({ ...crop, category: 'person' });
    expect(Refused.parse(person.json())).toMatchObject({ statusCode: 400, reason: 'invalid' });
    const large = await post({ ...crop, jpeg: 'A'.repeat(MASKS_LIMITS.bodyBytes) });
    expect(Refused.parse(large.json())).toMatchObject({ statusCode: 413, reason: 'too-large' });
    const nowhere = await post(crop, '/api/homes/nope/pets/appearance');
    expect(Gone.parse(nowhere.json()).statusCode).toBe(404);
    expect(asked).toEqual([]);
  });

  it('refuses a second crop of the same person while one is on its way', async () => {
    let finish = () => {};
    const arrived = new Promise<void>((resolve) => {
      serve = () => {
        resolve();
        return new Promise((answer) => (finish = () => answer(json(200, appearance))));
      };
    });
    const first = post(crop);
    await arrived;
    const second = await post(crop);
    expect(Refused.parse(second.json())).toMatchObject({ statusCode: 429, reason: 'too-many' });
    finish();
    expect((await first).statusCode).toBe(200);
    expect(asked).toHaveLength(1);
  });

  it('says that the service is busy, with no kind a caller could take for its own fault', async () => {
    serve = async () => json(503, problem('busy'));
    const res = await post(crop);
    expect(res.statusCode).toBe(503);
    expect(ApiError.strict().parse(res.json())).toEqual({
      statusCode: 503,
      error: 'Service Unavailable',
      message: MASKS_SAYS.busy,
    });
  });

  it('leaves nothing of a crop, a mask or a vector in the log, failed or not', async () => {
    lines.length = 0;
    await post(crop);
    person += 1;
    serve = async () => json(500, problem('failed'));
    expect((await post(crop)).statusCode).toBe(503);
    const log = lines.join('');
    expect(log).toContain('the mask service gave no answer');
    for (const secret of [
      crop.jpeg,
      'a crop of a cat',
      appearance.mask.png,
      '0.123456',
      '0.654321',
    ])
      expect(log).not.toContain(secret);
  });
});

describe('an api without a mask service', () => {
  it('says inference is off, and still answers a crop with 503', async () => {
    const ctx = await createTestApp({ MASKS_URL: '' });
    const homeId = HomeId.parse('appearance-off');
    try {
      await homeStore(ctx.database.db).insert({
        ...(await readHomeFile(mockHomeFile)),
        id: homeId,
      });
      const status = await injector(ctx)('GET', MASKS_STATUS_PATH);
      expect(MasksStatus.parse(status.json())).toEqual({ inference: 'off' });
      const res = await injector(ctx)('POST', `/api/homes/${homeId}/pets/appearance`, crop);
      expect(res.statusCode).toBe(503);
      expect(res.json()).toMatchObject({ message: MASKS_SAYS.off });
    } finally {
      await purgeHome(ctx.database.db, homeId);
      await ctx.app.close();
    }
  });
});
