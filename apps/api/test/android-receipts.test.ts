import { ListPlacementsResponse, Photo, PhotoId, Placement } from '@my-home/shared';
import { CaptureReceiptLookup, PlacementCommandReceiptLookup } from '@my-home/shared/android';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { conflict } from '../src/core/errors';
import { photoIngests, photos } from '../src/db/media-schema';
import { homes } from '../src/db/schema';
import { seedHomes } from '../src/db/seed';
import { history, placementCommands } from '../src/db/userdata-schema';
import { atomically, once } from '../src/write';
import { testSeedFiles } from './fixtures';
import { clearMedia, clearUserdata, createTestApp, testImage, uploadPayload } from './helpers';

const owner = { 'x-authentik-username': 'the-owner' };
const other = { 'x-authentik-username': 'someone-else' };
const capture = '5c6f0a52-6a0f-4a57-9d55-0f3a5a1d2e01';
const command = '5c6f0a52-6a0f-4a57-9d55-0f3a5a1d2e02';
const key = (id: string) => ({ 'idempotency-key': id });

describe('idempotent writes of the Android app', () => {
  let ctx: Awaited<ReturnType<typeof createTestApp>>;
  beforeAll(async () => {
    ctx = await createTestApp({ ENVIRONMENT_NAME: 'staging' });
  });
  beforeEach(async () => {
    await clearMedia(ctx);
    await clearUserdata(ctx);
    await ctx.database.db.delete(placementCommands);
    await ctx.database.db.delete(photoIngests);
    await seedHomes(ctx.database.db, { files: testSeedFiles });
  });
  afterAll(() => ctx.app.close());

  const request = (
    method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
    url: string,
    headers: Record<string, string>,
    payload?: object,
  ) => ctx.app.inject({ method, url, headers, ...(payload && { payload }) });

  describe('a photo upload with an Idempotency-Key', () => {
    const meta = (overrides: object = {}) => ({
      id: capture,
      levelId: 'souterrain',
      pose: { position: { x: -3, y: 1.5, z: 2.5 }, yaw: 0.5, pitch: -0.1, fovH: 1.2 },
      note: 'the bed',
      ...overrides,
    });
    const upload = async (
      data: object,
      image: Buffer,
      headers: Record<string, string> = { ...owner, ...key(capture) },
    ) => {
      const body = await uploadPayload(data, image);
      return ctx.app.inject({
        method: 'POST',
        url: '/api/homes/mock-home/photos',
        payload: body.payload,
        headers: { ...body.headers, ...headers },
      });
    };
    const stored = () => ctx.database.db.select({ id: photos.id }).from(photos);
    const lookup = async (id = capture, headers = owner) =>
      CaptureReceiptLookup.parse(
        (await request('GET', `/api/android/ingests/${id}`, headers)).json(),
      );

    it('creates once: an identical retry answers 200 with the same photo', async () => {
      const image = await testImage();
      const first = await upload(meta(), image);
      expect(first.statusCode, first.body).toBe(201);
      const again = await upload(meta(), image);
      expect(again.statusCode, again.body).toBe(200);
      expect(Photo.parse(again.json()).id).toBe(Photo.parse(first.json()).id);
      expect(await stored()).toHaveLength(1);
    });

    it('answers its receipt, with the hashes of what was submitted', async () => {
      expect(await lookup()).toEqual({ status: 'none' });
      await upload(meta(), await testImage());
      const found = await lookup();
      expect(found).toMatchObject({
        status: 'committed',
        resource: 'present',
        receipt: {
          captureId: capture,
          photoId: capture,
          homeId: 'mock-home',
          environment: 'staging',
          principalId: 'the-owner',
        },
      });
      expect(found.status === 'committed' && found.receipt.inputSha256).toMatch(/^[0-9a-f]{64}$/);
    });

    it('refuses other content under a used key, and says which part differs', async () => {
      await upload(meta(), await testImage());
      const otherImage = await upload(meta(), await testImage({ width: 80 }));
      expect(otherImage.statusCode).toBe(409);
      expect(otherImage.json()).toMatchObject({ kind: 'conflict', conflicts: ['image'] });
      const otherMeta = await upload(meta({ note: 'another note' }), await testImage());
      expect(otherMeta.json()).toMatchObject({ kind: 'conflict', conflicts: ['meta'] });
      expect(await stored()).toHaveLength(1);
    });

    it('needs the key to be the capture and the request to be signed in', async () => {
      const image = await testImage();
      const mismatch = await upload(meta({ id: command }), image);
      expect(mismatch.statusCode).toBe(400);
      expect((await upload(meta(), image, { ...owner, 'idempotency-key': 'abc' })).statusCode).toBe(
        400,
      );
      const anonymous = await upload(meta(), image, key(capture));
      expect(anonymous.statusCode).toBe(403);
      expect(await stored()).toHaveLength(0);
      expect(await lookup()).toEqual({ status: 'none' });
    });

    it('keeps the receipt of a removed photo, and a retry does not bring the photo back', async () => {
      const image = await testImage();
      await upload(meta(), image);
      expect((await request('DELETE', `/api/photos/${capture}`, owner)).statusCode).toBe(200);
      expect(await lookup()).toMatchObject({ status: 'committed', resource: 'removed' });
      await ctx.database.db.delete(photos).where(eq(photos.id, PhotoId.parse(capture)));
      expect(await lookup()).toMatchObject({ status: 'committed', resource: 'removed' });
      const retry = await upload(meta(), image);
      expect(retry.statusCode).toBe(404);
      expect(await stored()).toHaveLength(0);
    });

    it("shows a receipt only to its principal, and the same key is another principal's own", async () => {
      await upload(meta(), await testImage());
      expect(await lookup(capture, other)).toEqual({ status: 'none' });
      expect((await request('GET', `/api/android/ingests/${capture}`, {})).statusCode).toBe(403);
      expect((await request('GET', '/api/android/ingests/nonsense', owner)).statusCode).toBe(400);
    });

    it('leaves an upload without a key as it was', async () => {
      const image = await testImage();
      expect((await upload(meta(), image, owner)).statusCode).toBe(201);
      const twice = await upload(meta(), image, owner);
      expect(twice.statusCode).toBe(409);
      expect(twice.json()).toMatchObject({ kind: 'conflict', conflicts: [] });
      expect(await lookup()).toEqual({ status: 'none' });
    });
  });

  describe('a placement write with an Idempotency-Key', () => {
    const url = '/api/homes/mock-home/placements';
    const bed = {
      typeId: 'furniture.bed',
      levelId: 'souterrain',
      position: { x: -3, z: 2.5 },
      rotationY: 0,
    };
    const headers = { ...owner, ...key(command) };
    const list = async () =>
      ListPlacementsResponse.parse((await request('GET', url, owner)).json()).items;
    const lookup = async (id = command, as = owner) =>
      PlacementCommandReceiptLookup.parse(
        (await request('GET', `/api/android/placement-commands/${id}`, as)).json(),
      );

    it('places once: an identical retry answers 200 with the same placement and no second history row', async () => {
      const first = await request('POST', url, headers, bed);
      expect(first.statusCode, first.body).toBe(201);
      const again = await request('POST', url, headers, bed);
      expect(again.statusCode, again.body).toBe(200);
      expect(Placement.parse(again.json())).toEqual(Placement.parse(first.json()));
      expect(await list()).toHaveLength(1);
      expect(await ctx.database.db.select().from(history)).toHaveLength(1);
    });

    it('answers its receipt with the stored response', async () => {
      expect(await lookup()).toEqual({ status: 'none' });
      const placed = Placement.parse((await request('POST', url, headers, bed)).json());
      const found = await lookup();
      expect(found).toMatchObject({
        status: 'committed',
        resource: 'present',
        receipt: {
          commandId: command,
          method: 'POST',
          route: url,
          homeId: 'mock-home',
          placementId: placed.id,
          version: 1,
          principalId: 'the-owner',
        },
      });
      expect(await lookup(command, other)).toEqual({ status: 'none' });
    });

    it('refuses another request under a used key', async () => {
      await request('POST', url, headers, bed);
      const moved = await request('POST', url, headers, { ...bed, rotationY: 1 });
      expect(moved.statusCode).toBe(409);
      expect(moved.json()).toMatchObject({ kind: 'conflict', conflicts: ['command'] });
      expect(await list()).toHaveLength(1);
    });

    it('answers a committed PATCH again when it is retried with the version it was sent with', async () => {
      const placed = Placement.parse((await request('POST', url, owner, bed)).json());
      const patch = { version: placed.version, rotationY: 1.5 };
      const first = await request('PATCH', `${url}/${placed.id}`, headers, patch);
      expect(first.statusCode, first.body).toBe(200);
      expect(Placement.parse(first.json()).version).toBe(placed.version + 1);
      const again = await request('PATCH', `${url}/${placed.id}`, headers, patch);
      expect(again.statusCode, again.body).toBe(200);
      expect(again.json()).toEqual(first.json());
      const unkeyed = await request('PATCH', `${url}/${placed.id}`, owner, patch);
      expect(unkeyed.statusCode).toBe(409);
      expect(unkeyed.json()).toMatchObject({
        kind: 'conflict',
        currentVersion: placed.version + 1,
        conflicts: ['version'],
      });
      expect(await ctx.database.db.select().from(history)).toHaveLength(2);
    });

    it('answers a committed command from its receipt alone, whatever became of what it validated', async () => {
      const first = await request('POST', url, headers, bed);
      await ctx.database.db.delete(homes);
      const again = await request('POST', url, headers, bed);
      expect(again.statusCode, again.body).toBe(200);
      expect(again.json()).toEqual(first.json());
      const changed = await request('POST', url, headers, { ...bed, typeId: 'furniture.no-such' });
      expect(changed.json()).toMatchObject({ kind: 'conflict', conflicts: ['command'] });
    });

    it('does not consume the key of a refused request', async () => {
      const refused = await request('POST', url, headers, { ...bed, typeId: 'furniture.no-such' });
      expect(refused.statusCode).toBeGreaterThanOrEqual(400);
      expect(await lookup()).toEqual({ status: 'none' });
      expect((await request('POST', url, headers, bed)).statusCode).toBe(201);
    });

    it('says a removed placement is removed, with its receipt', async () => {
      const placed = Placement.parse((await request('POST', url, headers, bed)).json());
      const removed = await request(
        'DELETE',
        `${url}/${placed.id}?version=${placed.version}`,
        owner,
      );
      expect(removed.statusCode, removed.body).toBe(200);
      expect(await lookup()).toMatchObject({ status: 'committed', resource: 'removed' });
    });

    it('needs a signed-in principal', async () => {
      expect((await request('POST', url, key(command), bed)).statusCode).toBe(403);
      expect(await list()).toHaveLength(0);
    });
  });

  describe('once, the part of the write module', () => {
    const made = (tag: string | number) => ({
      commandId: command,
      environment: 'staging' as const,
      principalId: 'p',
      method: 'POST' as const,
      route: '/api/homes/mock-home/placements',
      requestSha256: 'a'.repeat(64),
      homeId: 'mock-home',
      placementId: `made-${tag}`,
      version: 1,
      response: null,
    });
    const claim = (requestHash: string) => ({
      table: placementCommands,
      principalId: 'p',
      key: command,
      requestHash,
      different: () => conflict('another request'),
    });

    it('runs two identical requests at the same time once', async () => {
      let runs = 0;
      const write = () =>
        atomically(ctx.database.db, (tx) =>
          once(tx, claim('h'), async () => {
            runs += 1;
            return made(runs);
          }),
        );
      const [a, b] = await Promise.all([write(), write()]);
      expect(runs).toBe(1);
      expect([a.replayed, b.replayed].sort()).toEqual([false, true]);
      expect(a.result).toEqual(b.result);
    });

    it('replays a stored result for the same request, and refuses another request with what it stored', async () => {
      const runs: string[] = [];
      const seen: unknown[] = [];
      const write = (hash: string) =>
        atomically(ctx.database.db, (tx) =>
          once(
            tx,
            {
              ...claim(hash),
              different: (stored) => {
                seen.push(stored);
                return conflict('another request', { conflicts: ['command'] });
              },
            },
            async () => {
              runs.push(hash);
              return made(hash);
            },
          ),
        );
      expect(await write('h')).toEqual({ replayed: false, result: made('h') });
      expect(await write('h')).toEqual({ replayed: true, result: made('h') });
      await expect(write('other')).rejects.toMatchObject({
        statusCode: 409,
        body: { conflicts: ['command'] },
      });
      expect(runs).toEqual(['h']);
      expect(seen).toEqual([made('h')]);
      expect(await ctx.database.db.select().from(placementCommands)).toMatchObject([
        { principalId: 'p', key: command, requestHash: 'h', result: made('h') },
      ]);
    });

    it('runs the work of a claim that holds no result yet, whatever its hash was', async () => {
      await ctx.database.db
        .insert(placementCommands)
        .values({ principalId: 'p', key: command, requestHash: 'old', result: null });
      const { replayed, result } = await atomically(ctx.database.db, (tx) =>
        once(tx, claim('new'), async () => made('now')),
      );
      expect({ replayed, result }).toEqual({ replayed: false, result: made('now') });
      expect(await ctx.database.db.select().from(placementCommands)).toMatchObject([
        { requestHash: 'new', result: made('now') },
      ]);
    });

    it('leaves no key behind when the work fails', async () => {
      await expect(
        atomically(ctx.database.db, (tx) =>
          once(tx, claim('h'), async () => {
            throw new Error('refused');
          }),
        ),
      ).rejects.toThrow('refused');
      expect(await ctx.database.db.select().from(placementCommands)).toHaveLength(0);
    });
  });
});
