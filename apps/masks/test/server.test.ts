import { readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { Appearance, MASKS_LIMITS } from '@my-home/shared/masks';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { appearances, type Embedder } from '../src/appearance';
import { masksServer, type Look } from '../src/server';
import { WAITING } from '../src/queue';
import { BOX, jpeg, leftHalf, listening, threeNumbers } from './helpers';

type Running = Awaited<ReturnType<typeof listening>>;
const running: Running[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(running.splice(0).map(({ close }) => close()));
});

async function serve(look: () => Look | null, log?: (line: string) => void) {
  const service = await listening(masksServer({ look, ...(log && { log }) }));
  running.push(service);
  return service;
}
const works = appearances(leftHalf(), threeNumbers);
const pet = async () => ({ category: 'pet', box: BOX, jpeg: await jpeg() });

describe('the masks service over HTTP', () => {
  it('answers a crop of a pet with its mask and its vector, and keeps nothing in a cache', async () => {
    const service = await serve(() => works);
    const response = await service.post(await pet());
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(Appearance.parse(await response.json()).vector.values).toEqual([0.6, 0, 0.8]);
  });

  it('says that it is starting until its models are loaded', async () => {
    let look: Look | null = null;
    const service = await serve(() => look);
    const early = await service.get('/health');
    expect([early.status, await early.json()]).toEqual([503, { status: 'starting' }]);
    const refused = await service.post(await pet());
    expect([refused.status, await refused.json()]).toEqual([
      503,
      { kind: 'starting', message: 'The models are loading' },
    ]);
    look = works;
    const ready = await service.get('/health');
    expect([ready.status, await ready.json()]).toEqual([200, { status: 'ok' }]);
  });

  it('refuses a crop of anything but a pet, and whatever is no request', async () => {
    const asked = vi.fn(works);
    const service = await serve(() => asked);
    const { jpeg: picture } = await pet();
    const bodies = [
      { category: 'person', box: BOX, jpeg: picture },
      { box: BOX, jpeg: picture },
      { category: 'pet', jpeg: picture },
      { category: 'pet', box: BOX, jpeg: picture, name: 'extra' },
      { category: 'pet', box: BOX, jpeg: 'no base64!' },
      'no json',
      { category: 'pet', box: BOX, jpeg: 'A'.repeat(MASKS_LIMITS.bodyBytes) },
    ];
    for (const body of bodies) {
      const response = await service.post(body);
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ kind: 'invalid' });
    }
    expect(asked).not.toHaveBeenCalled();
    expect((await service.get('/appearance')).status).toBe(404);
    expect((await service.post({}, '/health')).status).toBe(404);
  });

  it('works on one crop at a time and refuses when too many wait', async () => {
    let most = 0;
    let now = 0;
    const open: (() => void)[] = [];
    const slow: Look = async (request) => {
      most = Math.max(most, ++now);
      await new Promise<void>((resolve) => open.push(resolve));
      now--;
      return works(request);
    };
    const service = await serve(() => slow);
    const body = await pet();
    const held = Array.from({ length: WAITING + 1 }, () => service.post(body));
    await vi.waitFor(async () => expect((await service.post(body)).status).toBe(503));
    for (let n = 0; n <= WAITING; n++) {
      await vi.waitFor(() => expect(open).toHaveLength(1));
      open.pop()?.();
    }
    expect((await Promise.all(held)).map(({ status }) => status)).toEqual([200, 200, 200]);
    expect(most).toBe(1);
  });

  it('goes on after a crop that failed', async () => {
    let fail = true;
    const service = await serve(
      () => (request) => {
        if (!fail) return works(request);
        fail = false;
        throw new RangeError('the runtime says no');
      },
      () => {},
    );
    const failed = await service.post(await pet());
    expect([failed.status, await failed.json()]).toEqual([
      500,
      { kind: 'failed', message: 'The crop could not be read by the models' },
    ]);
    expect((await service.post(await pet())).status).toBe(200);
  });
});

describe('a crop, its mask and its vector', () => {
  it('are neither logged nor written, also when the models fail with them in the message', async () => {
    const said: string[] = [];
    const hear = (...parts: unknown[]) => {
      said.push(parts.map(String).join(' '));
      return true;
    };
    for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const)
      vi.spyOn(console, method).mockImplementation(hear);
    vi.spyOn(process.stdout, 'write').mockImplementation(hear);
    vi.spyOn(process.stderr, 'write').mockImplementation(hear);
    const before = new Set(readdirSync(tmpdir()));
    const body = await pet();
    let fail = false;
    const embedder: Embedder = {
      name: 'leaks',
      embed: async (picture) => {
        if (fail) throw new Error(`cannot embed ${body.jpeg}`);
        return threeNumbers.embed(picture);
      },
    };
    const service = await serve(() => appearances(leftHalf(), embedder));
    const answer = Appearance.parse(await (await service.post(body)).json());
    fail = true;
    expect((await service.post(body)).status).toBe(500);
    expect((await service.post({ ...body, category: 'person' })).status).toBe(400);
    expect(said).toEqual(['masks: a crop failed: Error']);
    for (const secret of [body.jpeg, answer.mask.png, '0.6'])
      expect(said.join('\n')).not.toContain(secret);
    const mine = readdirSync(tmpdir()).filter(
      (name) => !before.has(name) && /masks|crop/.test(name),
    );
    expect(mine).toEqual([]);
  });
});
