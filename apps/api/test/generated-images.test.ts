import {
  ApiError,
  EmptyTrashResponse,
  GeneratedImage,
  ImageGenerationAttempt,
  ImageGenerationLimit,
  ListGeneratedImagesResponse,
  ListImageGenerationAttemptsResponse,
  Photo,
  TrashResponse,
  type CreateGeneratedImageMeta,
} from '@my-home/shared';
import sharp from 'sharp';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { generatedImageStore } from '../src/db/generated-images';
import { homes } from '../src/db/schema';
import { seed } from '../src/db/seed';
import { mockHomeFile } from './fixtures';
import { clearMedia, createTestApp, injector, testImage, uploadPayload } from './helpers';

const BOT = { 'x-authentik-username': 'nntin-bot' };
const DECLARED_AGENT = { 'x-my-home-actor': 'agent' };
const OWNER = { 'x-authentik-username': 'the-owner' };
const AGENTS = [
  ['the bot by its identity', BOT],
  ['an agent by its own word', DECLARED_AGENT],
] as const;
const UNKNOWN = 'ai-00000000-0000-4000-8000-000000000000';

describe('generated images API', () => {
  let ctx: Awaited<ReturnType<typeof createTestApp>>;
  let inject: ReturnType<typeof injector>;
  let image: Buffer;
  let photoId: string;

  beforeEach(async () => {
    if (ctx) await ctx.database.db.delete(homes);
    else ctx = await createTestApp({ PHOTO_MAX_UPLOAD_BYTES: '200000' });
    inject = injector(ctx);
    await clearMedia(ctx);
    await seed(ctx.database.db, { file: mockHomeFile });
    image ??= await testImage();
    photoId = (await photo()).id;
  });
  afterAll(() => ctx.app.close());

  const photo = async (home = 'mock-home') => {
    const res = await ctx.app.inject({
      method: 'POST',
      url: `/api/homes/${home}/photos`,
      ...(await uploadPayload(
        { levelId: 'souterrain', pose: { position: { x: -3, y: -1, z: 2.5 }, yaw: 0.5, pitch: 0 } },
        image,
      )),
    });
    expect(res.statusCode, res.body).toBe(201);
    return Photo.parse(res.json());
  };

  const meta = (overrides: Partial<CreateGeneratedImageMeta> = {}): CreateGeneratedImageMeta => ({
    kind: 'cleanup',
    sources: [{ kind: 'photo', id: photoId, role: 'base' }],
    prompt: 'Remove the mess from this room photo.',
    template: 'cleanup@1',
    model: 'codex default',
    generatorVersion: 'codex-cli 0.172.0',
    ...overrides,
  });

  const post = async (
    data: unknown,
    file: Buffer | null = image,
    headers: Record<string, string> = BOT,
    home = 'mock-home',
  ) => {
    const payload = await uploadPayload(data, file ?? undefined);
    return ctx.app.inject({
      method: 'POST',
      url: `/api/homes/${home}/generated-images`,
      payload: payload.payload,
      headers: { ...payload.headers, ...headers },
    });
  };

  const upload = async (overrides: Partial<CreateGeneratedImageMeta> = {}) => {
    const res = await post(meta(overrides));
    expect(res.statusCode, res.body).toBe(201);
    return GeneratedImage.parse(res.json());
  };

  const list = async (query = '') => {
    const res = await inject('GET', `/api/homes/mock-home/generated-images${query}`);
    expect(res.statusCode, res.body).toBe(200);
    return ListGeneratedImagesResponse.parse(res.json());
  };
  const ids = async (query = '') => (await list(query)).items.map((item) => item.id);
  const refusal = (res: { body: string; json: () => unknown }) => ApiError.parse(res.json());
  const current = async (id: string) =>
    GeneratedImage.parse((await inject('GET', `/api/generated-images/${id}`)).json());
  const patch = async (id: string, body: object, headers: Record<string, string> = OWNER) =>
    inject(
      'PATCH',
      `/api/generated-images/${id}`,
      { version: (await current(id)).version, ...body },
      headers,
    );

  describe('upload', () => {
    it('stores a pending image with a server-issued ai- id, its sources and who made it', async () => {
      const created = await upload({ subjects: [{ kind: 'type', id: 'furniture.bed' }] });
      expect(created.id).toMatch(/^ai-[0-9a-f-]{36}$/);
      expect(created).toMatchObject({
        homeId: 'mock-home',
        kind: 'cleanup',
        status: 'pending',
        generator: 'codex',
        template: 'cleanup@1',
        actor: 'agent',
        actorName: 'nntin-bot',
        supersedesId: null,
        sources: [{ kind: 'photo', id: photoId, role: 'base', status: 'current' }],
        subjects: [{ kind: 'type', id: 'furniture.bed', status: 'current' }],
        deletedAt: null,
      });
      expect(created.image).toMatchObject({ contentType: 'image/webp', width: 64, height: 48 });
    });

    it('serves the image and the thumbnail as WebP without metadata', async () => {
      const withExif = await testImage({ exif: { IFD0: { Copyright: 'someone' } } });
      const res = await post(meta(), withExif);
      const created = GeneratedImage.parse(res.json());
      for (const kind of ['image', 'thumbnail'] as const) {
        const got = await inject('GET', `/api/generated-images/${created.id}/${kind}`);
        expect(got.statusCode).toBe(200);
        expect(got.headers['content-type']).toBe('image/webp');
        const info = await sharp(got.rawPayload).metadata();
        expect(info.format).toBe('webp');
        expect(info.exif).toBeUndefined();
      }
    });

    it('keeps a texture square and at its size', async () => {
      const texture = await upload({
        kind: 'texture',
        sources: [{ kind: 'photo', id: photoId, role: 'reference' }],
        params: { crop: '600x600+900+1200', material: 'oak planks', tileSize: 1024 },
      });
      expect(texture.params).toEqual({
        crop: '600x600+900+1200',
        material: 'oak planks',
        tileSize: 1024,
      });
      const square = await post(
        meta({ kind: 'texture' }),
        await testImage({ width: 1254, height: 1254, format: 'png' }),
      );
      expect(GeneratedImage.parse(square.json()).image).toMatchObject({
        width: 1254,
        height: 1254,
      });
    });

    it('takes several sources in order, a generated image among them', async () => {
      const render = await upload({ kind: 'model-render', generator: 'my-home', sources: [] });
      const second = await photo();
      const composite = await upload({
        kind: 'geometry',
        sources: [
          { kind: 'photo', id: photoId, role: 'base' },
          { kind: 'generated', id: render.id, role: 'geometry' },
          { kind: 'photo', id: second.id, role: 'reference' },
        ],
      });
      expect(composite.sources.map((s) => `${s.kind}:${s.role}:${s.status}`)).toEqual([
        'photo:base:current',
        'generated:geometry:current',
        'photo:reference:current',
      ]);
    });

    it("stores the owner's model render as approved, and an agent's as pending", async () => {
      const render = meta({
        kind: 'model-render',
        generator: 'my-home',
        sources: [{ kind: 'photo', id: photoId, role: 'reference' }],
        params: { photoId, viewport: '1440x1080', commit: 'abc1234' },
      });
      const owners = await post(render, image, OWNER);
      expect(owners.statusCode, owners.body).toBe(201);
      expect(GeneratedImage.parse(owners.json())).toMatchObject({
        status: 'approved',
        actor: 'owner',
        params: { photoId },
      });
      for (const [, headers] of AGENTS) {
        const agents = await post(render, image, headers);
        expect(GeneratedImage.parse(agents.json()).status).toBe('pending');
      }
      const cleanup = await post(meta(), image, OWNER);
      expect(GeneratedImage.parse(cleanup.json()).status).toBe('pending');
    });

    it('refuses a source that is not in the home', async () => {
      const res = await post(
        meta({ sources: [{ kind: 'photo', id: 'no-such-photo', role: 'base' }] }),
      );
      expect(res.statusCode).toBe(400);
      expect(refusal(res).message).toContain('Source photo "no-such-photo" is not in this home');
      expect((await list()).total).toBe(0);
    });

    it('refuses a generated image without a source, unless it is a model render', async () => {
      const res = await post(meta({ sources: [] }));
      expect(res.statusCode).toBe(400);
      expect(refusal(res).message).toContain('Name at least one source');
      const render = await post(meta({ kind: 'model-render', generator: 'codex', sources: [] }));
      expect(render.statusCode).toBe(400);
      expect(refusal(render).message).toContain('A model render is made by "my-home"');
    });

    it('refuses an unknown kind, a missing image, a missing meta and another content type', async () => {
      expect((await post({ ...meta(), kind: 'sketch' })).statusCode).toBe(400);
      expect((await post(meta(), null)).statusCode).toBe(400);
      expect((await post(undefined)).statusCode).toBe(400);
      expect((await post(meta(), Buffer.from('not an image'))).statusCode).toBe(415);
      const json = await inject('POST', '/api/homes/mock-home/generated-images', meta());
      expect(json.statusCode).toBe(400);
    });

    it('accepts a given ai- id once', async () => {
      const id = 'ai-11111111-2222-4333-8444-555555555555';
      expect((await upload({ id })).id).toBe(id);
      expect((await post(meta({ id }))).statusCode).toBe(409);
      expect((await post(meta({ id: 'photo-like-id' }))).statusCode).toBe(400);
    });

    it('links a retry to the image it supersedes and keeps both', async () => {
      const first = await upload();
      const retry = await upload({ supersedesId: first.id });
      expect(retry.supersedesId).toBe(first.id);
      expect(await ids()).toEqual(expect.arrayContaining([first.id, retry.id]));
      const res = await post(meta({ supersedesId: UNKNOWN }));
      expect(res.statusCode).toBe(400);
      expect(refusal(res).message).toContain('cannot be superseded');
    });

    it('records the owner as the actor of an upload by the owner', async () => {
      const res = await post(meta(), image, OWNER);
      expect(GeneratedImage.parse(res.json())).toMatchObject({
        actor: 'owner',
        actorName: 'the-owner',
      });
    });
  });

  describe('list and get', () => {
    it('filters by kind, status, source and subject', async () => {
      const other = await photo();
      const cleanup = await upload({ subjects: [{ kind: 'type', id: 'furniture.bed' }] });
      const texture = await upload({
        kind: 'texture',
        sources: [{ kind: 'photo', id: other.id, role: 'reference' }],
      });
      await patch(texture.id, { status: 'approved' });
      expect(await ids('?kind=texture')).toEqual([texture.id]);
      expect(await ids('?status=approved')).toEqual([texture.id]);
      expect(await ids('?status=pending')).toEqual([cleanup.id]);
      expect(await ids(`?source=photo:${photoId}`)).toEqual([cleanup.id]);
      expect(await ids(`?source=photo:${other.id}`)).toEqual([texture.id]);
      expect(await ids('?subject=type:furniture.bed')).toEqual([cleanup.id]);
      expect((await list('?limit=1')).total).toBe(2);
      expect((await inject('GET', '/api/homes/mock-home/generated-images?kind=x')).statusCode).toBe(
        400,
      );
    });

    it('never lists a generated image among the photos, and counts it on its source photo', async () => {
      await upload();
      await upload({ kind: 'geometry' });
      const photos = await inject('GET', '/api/homes/mock-home/photos');
      const items = (photos.json() as { items: Photo[] }).items;
      expect(items.map((p) => p.id)).toEqual([photoId]);
      expect(items[0]!.generated).toBe(2);
      const single = Photo.parse((await inject('GET', `/api/photos/${photoId}`)).json());
      expect(single.generated).toBe(2);
    });

    it('answers 404 for an unknown id and 400 for an id that is not an ai- id', async () => {
      expect((await inject('GET', `/api/generated-images/${UNKNOWN}`)).statusCode).toBe(404);
      expect((await inject('GET', `/api/generated-images/${UNKNOWN}/image`)).statusCode).toBe(404);
      expect((await inject('GET', `/api/generated-images/${photoId}`)).statusCode).toBe(400);
    });

    it('resolves a source that went to the trash as deleted and a purged one as missing', async () => {
      const created = await upload();
      await inject('DELETE', `/api/photos/${photoId}`, undefined, OWNER);
      const get = async () =>
        GeneratedImage.parse((await inject('GET', `/api/generated-images/${created.id}`)).json());
      expect((await get()).sources[0]!.status).toBe('deleted');
      await inject('POST', `/api/photos/${photoId}/purge`, undefined, OWNER);
      expect((await get()).sources[0]).toMatchObject({ id: photoId, status: 'missing' });
    });
  });

  describe('approval', () => {
    it('lets the owner approve, set back to pending, reject and approve again', async () => {
      const created = await upload();
      expect(created.version).toBe(1);
      const moves = ['approved', 'pending', 'rejected', 'pending', 'approved'] as const;
      for (const [n, status] of moves.entries()) {
        const res = await patch(created.id, { status });
        expect(res.statusCode, res.body).toBe(200);
        expect(GeneratedImage.parse(res.json())).toMatchObject({ status, version: n + 2 });
      }
    });

    it('refuses a move the table does not allow, and keeps the version', async () => {
      const created = await upload();
      await patch(created.id, { status: 'approved' });
      const res = await patch(created.id, { status: 'rejected' });
      expect(res.statusCode).toBe(409);
      expect(res.json()).toMatchObject({ currentVersion: 2, conflicts: ['status'] });
      expect(refusal(res).message).toContain('set it back to pending first');
      expect(await current(created.id)).toMatchObject({ status: 'approved', version: 2 });
    });

    it('never approves an image in the trash', async () => {
      const created = await upload();
      await inject('DELETE', `/api/generated-images/${created.id}`, undefined, OWNER);
      const res = await patch(created.id, { status: 'approved' });
      expect(res.statusCode).toBe(409);
      expect(refusal(res).message).toContain('in the trash');
      expect(await current(created.id)).toMatchObject({ status: 'pending' });
    });

    it('answers a stale version with 409 and the current version', async () => {
      const created = await upload();
      await patch(created.id, { note: 'one' }, BOT);
      const url = `/api/generated-images/${created.id}`;
      const res = await inject('PATCH', url, { version: 1, status: 'approved' }, OWNER);
      expect(res.statusCode).toBe(409);
      expect(res.json()).toMatchObject({ currentVersion: 2, conflicts: ['version'] });
      expect(await current(created.id)).toMatchObject({ status: 'pending', note: 'one' });
      expect((await inject('PATCH', url, { status: 'approved' }, OWNER)).statusCode).toBe(400);
    });

    it('keeps the version when nothing changes, and lets the agent and the owner race safely', async () => {
      const created = await upload();
      const same = await patch(created.id, { note: '', status: 'pending' });
      expect(GeneratedImage.parse(same.json()).version).toBe(1);
      const bare = await patch(created.id, {});
      expect(GeneratedImage.parse(bare.json()).version).toBe(1);
      const url = `/api/generated-images/${created.id}`;
      const [owner, agent] = await Promise.all([
        inject('PATCH', url, { version: 1, status: 'approved' }, OWNER),
        inject('PATCH', url, { version: 1, subjects: [{ kind: 'type', id: 'x' }] }, BOT),
      ]);
      expect([owner.statusCode, agent.statusCode].sort()).toEqual([200, 409]);
      expect((await current(created.id)).version).toBe(2);
    });

    it('is not found for an unknown id', async () => {
      const res = await inject('PATCH', `/api/generated-images/${UNKNOWN}`, { version: 1 }, OWNER);
      expect(res.statusCode).toBe(404);
      expect(refusal(res).message).toBe(`Generated image "${UNKNOWN}" not found`);
    });

    it.each(AGENTS)('answers %s with 403 on a status change', async (_who, headers) => {
      const created = await upload();
      const res = await patch(created.id, { status: 'approved' }, headers);
      expect(res.statusCode).toBe(403);
      expect(refusal(res).message).toContain('never approves or rejects');
      expect((await list()).items[0]!.status).toBe('pending');
    });

    it('lets an agent change the note, the tags and the subjects, and nothing else', async () => {
      const created = await upload();
      const res = await patch(
        created.id,
        { note: 'bed kept', tags: ['Bedroom', 'bedroom'], subjects: [{ kind: 'type', id: 'x' }] },
        BOT,
      );
      expect(GeneratedImage.parse(res.json())).toMatchObject({
        note: 'bed kept',
        tags: ['bedroom'],
        subjects: [{ kind: 'type', id: 'x', status: 'missing' }],
        prompt: created.prompt,
      });
      const prompt = await patch(created.id, { prompt: 'another' });
      expect(prompt.statusCode).toBe(400);
    });
  });

  describe('a texture for the viewer', () => {
    const texture = (id: string, headers?: Record<string, string>) =>
      ctx.app.inject({
        method: 'GET',
        url: `/api/generated-images/${id}/texture`,
        ...(headers && { headers }),
      });
    const approve = (id: string) => patch(id, { status: 'approved' });

    it('is served only once the owner approved it', async () => {
      const created = await upload(meta({ kind: 'texture' }));
      const pending = await texture(created.id);
      expect(pending.statusCode).toBe(404);
      expect(refusal(pending).message).toContain('not an approved texture');
      await approve(created.id);
      const served = await texture(created.id);
      expect(served.statusCode).toBe(200);
      expect(served.headers['content-type']).toBe('image/webp');
      expect(served.headers['cache-control']).toBe('private, no-cache');
      expect((await sharp(served.rawPayload).metadata()).format).toBe('webp');
      const again = await texture(created.id, {
        'if-none-match': String(served.headers.etag),
      });
      expect(again.statusCode).toBe(304);
    });

    it('is gone again once set back to pending or in the trash, and back when restored', async () => {
      const created = await upload(meta({ kind: 'texture' }));
      const url = `/api/generated-images/${created.id}`;
      await approve(created.id);
      await patch(created.id, { status: 'pending' });
      expect((await texture(created.id)).statusCode).toBe(404);
      await approve(created.id);
      await inject('DELETE', url, undefined, OWNER);
      expect((await texture(created.id)).statusCode).toBe(404);
      await inject('POST', `${url}/restore`, undefined, OWNER);
      expect((await texture(created.id)).statusCode).toBe(200);
    });

    it('serves an approved artwork as a texture, and neither a pending nor a rejected one', async () => {
      const artwork = await upload(meta({ kind: 'artwork' }));
      const pending = await texture(artwork.id);
      expect(pending.statusCode).toBe(404);
      expect(refusal(pending).message).toContain('not an approved texture or artwork');
      await approve(artwork.id);
      const served = await texture(artwork.id);
      expect(served.statusCode).toBe(200);
      expect(served.headers['content-type']).toBe('image/webp');
      const rejected = await upload(meta({ kind: 'artwork' }));
      await patch(rejected.id, { status: 'rejected' });
      expect((await texture(rejected.id)).statusCode).toBe(404);
    });

    it('never serves an approved image of another kind, nor an unknown id', async () => {
      const cleanup = await upload();
      await approve(cleanup.id);
      expect((await texture(cleanup.id)).statusCode).toBe(404);
      expect((await texture(UNKNOWN)).statusCode).toBe(404);
      expect((await texture('not-an-id')).statusCode).toBe(400);
    });
  });

  describe('the trash', () => {
    it.each(AGENTS)('answers %s with 403 on delete and purge', async (_who, headers) => {
      const created = await upload();
      const url = `/api/generated-images/${created.id}`;
      expect((await inject('DELETE', url, undefined, headers)).statusCode).toBe(403);
      await inject('DELETE', url, undefined, OWNER);
      expect((await inject('POST', `${url}/purge`, undefined, headers)).statusCode).toBe(403);
      expect((await inject('GET', url)).statusCode).toBe(200);
    });

    it('deletes softly, shows the image in the trash and restores it with its status', async () => {
      const created = await upload();
      const url = `/api/generated-images/${created.id}`;
      await patch(created.id, { status: 'approved' });
      const deleted = await inject('DELETE', url, undefined, OWNER);
      expect(GeneratedImage.parse(deleted.json()).purgeAt).not.toBeNull();
      expect(await ids()).toEqual([]);
      const trash = TrashResponse.parse((await inject('GET', '/api/homes/mock-home/trash')).json());
      expect(trash.generatedImages?.map((item) => item.id)).toEqual([created.id]);
      const counted = Photo.parse((await inject('GET', `/api/photos/${photoId}`)).json());
      expect(counted.generated).toBe(0);
      const restored = await inject('POST', `${url}/restore`, undefined, BOT);
      expect(GeneratedImage.parse(restored.json())).toMatchObject({
        status: 'approved',
        deletedAt: null,
      });
    });

    it('purges only from the trash, with the bytes', async () => {
      const created = await upload();
      const url = `/api/generated-images/${created.id}`;
      expect((await inject('POST', `${url}/purge`, undefined, OWNER)).statusCode).toBe(409);
      await inject('DELETE', url, undefined, OWNER);
      expect((await inject('POST', `${url}/purge`, undefined, OWNER)).statusCode).toBe(204);
      expect((await inject('GET', `${url}/image`)).statusCode).toBe(404);
      expect((await inject('POST', `${url}/purge`, undefined, OWNER)).statusCode).toBe(404);
    });

    it('empties with the home trash and expires after the retention', async () => {
      const first = await upload();
      const second = await upload();
      await inject('DELETE', `/api/generated-images/${first.id}`, undefined, OWNER);
      const emptied = await inject('POST', '/api/homes/mock-home/trash/empty', undefined, OWNER);
      expect(EmptyTrashResponse.parse(emptied.json()).purgedGeneratedImages).toBe(1);
      await inject('DELETE', `/api/generated-images/${second.id}`, undefined, OWNER);
      const store = generatedImageStore(ctx.database.db, { retentionDays: 30 });
      expect(await store.purgeExpired(new Date(Date.now() + 29 * 86_400_000))).toBe(0);
      expect(await store.purgeExpired(new Date(Date.now() + 31 * 86_400_000))).toBe(1);
    });
  });

  describe('the generation limit', () => {
    const later = '2100-01-01T00:00:00.000Z';
    const limit = async () =>
      ImageGenerationLimit.parse((await inject('GET', '/api/image-generation/limit')).json());

    it('is not blocked when nothing was recorded', async () => {
      expect(await limit()).toEqual({
        provider: 'codex',
        blocked: false,
        blockedUntil: null,
        estimated: false,
        message: '',
        recordedBy: null,
        recordedAt: null,
      });
    });

    it('records a reset time and only ever moves it later', async () => {
      const put = (body: unknown) => inject('PUT', '/api/image-generation/limit', body, BOT);
      const first = await put({ blockedUntil: later, message: 'usage limit' });
      expect(ImageGenerationLimit.parse(first.json())).toMatchObject({
        blocked: true,
        blockedUntil: later,
        estimated: false,
        message: 'usage limit',
        recordedBy: 'agent',
      });
      await put({ blockedUntil: '2099-01-01T00:00:00.000Z', estimated: true, message: 'earlier' });
      expect(await limit()).toMatchObject({ blockedUntil: later, estimated: false });
      await put({ blockedUntil: '2101-01-01T00:00:00.000Z', estimated: true });
      expect(await limit()).toMatchObject({
        blockedUntil: '2101-01-01T00:00:00.000Z',
        estimated: true,
      });
    });

    it('is not blocked once the time has passed', async () => {
      await inject('PUT', '/api/image-generation/limit', {
        blockedUntil: '2020-01-01T00:00:00.000Z',
      });
      expect(await limit()).toMatchObject({
        blocked: false,
        blockedUntil: '2020-01-01T00:00:00.000Z',
      });
    });

    it('is cleared by the owner only', async () => {
      await inject('PUT', '/api/image-generation/limit', { blockedUntil: later }, BOT);
      for (const [, headers] of AGENTS) {
        const res = await inject('DELETE', '/api/image-generation/limit', undefined, headers);
        expect(res.statusCode).toBe(403);
      }
      expect((await limit()).blocked).toBe(true);
      const cleared = await inject('DELETE', '/api/image-generation/limit', undefined, OWNER);
      expect(ImageGenerationLimit.parse(cleared.json()).blocked).toBe(false);
    });

    it('refuses a reset time that is not a timestamp and an unknown provider', async () => {
      const put = (body: unknown) => inject('PUT', '/api/image-generation/limit', body);
      expect((await put({ blockedUntil: 'tomorrow' })).statusCode).toBe(400);
      expect((await put({ blockedUntil: later, provider: 'other' })).statusCode).toBe(400);
    });
  });

  describe('attempts', () => {
    it('records every outcome and counts the calls of the last 24 hours', async () => {
      const created = await upload();
      const outcomes = ['ok', 'rate_limited', 'refused', 'error', 'rejected-by-check'] as const;
      for (const outcome of outcomes) {
        const res = await inject(
          'POST',
          '/api/image-generation/attempts',
          { skill: 'cleanup', outcome, ...(outcome === 'ok' && { generatedImageId: created.id }) },
          BOT,
        );
        expect(res.statusCode, res.body).toBe(201);
        expect(ImageGenerationAttempt.parse(res.json())).toMatchObject({
          provider: 'codex',
          outcome,
          actor: 'agent',
        });
      }
      const all = ListImageGenerationAttemptsResponse.parse(
        (await inject('GET', '/api/image-generation/attempts')).json(),
      );
      expect(all.total).toBe(5);
      expect(all.items.find((a) => a.outcome === 'ok')?.generatedImageId).toBe(created.id);
      const none = ListImageGenerationAttemptsResponse.parse(
        (await inject('GET', '/api/image-generation/attempts?since=2100-01-01T00:00:00Z')).json(),
      );
      expect(none.total).toBe(0);
    });

    it('refuses an unknown skill or outcome', async () => {
      const post = (body: unknown) => inject('POST', '/api/image-generation/attempts', body);
      expect((await post({ skill: 'paint', outcome: 'ok' })).statusCode).toBe(400);
      expect((await post({ skill: 'cleanup', outcome: 'fine' })).statusCode).toBe(400);
    });
  });
});
