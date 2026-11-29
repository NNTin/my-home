import {
  ApiError,
  EmptyTrashResponse,
  Photo,
  PhotoRequest,
  type CreatePhotoMeta,
} from '@my-home/shared';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { seed } from '../src/db/seed';
import { homes } from '../src/db/schema';
import { mockHomeFile } from './fixtures';
import { clearMedia, createTestApp, injector, testImage, uploadPayload } from './helpers';

const BOT = { 'x-authentik-username': 'nntin-bot' };
const DECLARED_AGENT = { 'x-my-home-actor': 'agent' };
const OWNER = { 'x-authentik-username': 'the-owner' };
const AGENTS = [
  ['the bot by its identity', BOT],
  ['an agent by its own word', DECLARED_AGENT],
] as const;

const meta: CreatePhotoMeta = {
  levelId: 'souterrain',
  pose: { position: { x: -3, y: -1, z: 2.5 }, yaw: 0.5, pitch: -0.1, fovH: 1.2 },
};

describe('only the owner deletes or purges photos and photo requests', () => {
  let ctx: Awaited<ReturnType<typeof createTestApp>>;
  let inject: ReturnType<typeof injector>;
  let image: Buffer;

  beforeEach(async () => {
    if (ctx) await ctx.database.db.delete(homes);
    else ctx = await createTestApp();
    inject = injector(ctx);
    await clearMedia(ctx);
    await seed(ctx.database.db, { file: mockHomeFile });
    image ??= await testImage();
  });
  afterAll(() => ctx.app.close());

  const photo = async () => {
    const res = await ctx.app.inject({
      method: 'POST',
      url: '/api/homes/mock-home/photos',
      ...(await uploadPayload(meta, image)),
    });
    expect(res.statusCode, res.body).toBe(201);
    return Photo.parse(res.json());
  };
  const request = async () => {
    const res = await inject('POST', '/api/homes/mock-home/photo-requests', {
      levelId: 'souterrain',
      position: { x: 3, z: -2 },
      reason: 'Which wall has the window?',
      requester: 'agent',
    });
    expect(res.statusCode, res.body).toBe(201);
    return PhotoRequest.parse(res.json());
  };
  const refused = (res: Awaited<ReturnType<typeof inject>>) => {
    expect(res.statusCode, res.body).toBe(403);
    const body = ApiError.parse(res.json());
    expect(body.message).toMatch(/An agent never deletes or purges photos or photo requests/);
    expect(body.message).toMatch(/\/cancel/);
  };
  const deletedAt = async (url: string) => (await inject('GET', url)).json().deletedAt;

  describe.each(AGENTS)('%s', (_, headers) => {
    it('cannot move a photo to the trash or purge it', async () => {
      const { id } = await photo();
      refused(await inject('DELETE', `/api/photos/${id}`, undefined, headers));
      expect(await deletedAt(`/api/photos/${id}`)).toBeNull();
      expect((await inject('DELETE', `/api/photos/${id}`)).statusCode).toBe(200);
      refused(await inject('POST', `/api/photos/${id}/purge`, undefined, headers));
      expect(await deletedAt(`/api/photos/${id}`)).not.toBeNull();
    });

    it('cannot move a photo request to the trash or purge it', async () => {
      const { id } = await request();
      refused(await inject('DELETE', `/api/photo-requests/${id}`, undefined, headers));
      expect(await deletedAt(`/api/photo-requests/${id}`)).toBeNull();
      expect((await inject('DELETE', `/api/photo-requests/${id}`)).statusCode).toBe(200);
      refused(await inject('POST', `/api/photo-requests/${id}/purge`, undefined, headers));
      expect((await inject('GET', `/api/photo-requests/${id}`)).statusCode).toBe(200);
    });

    it('cannot empty the trash', async () => {
      const { id } = await photo();
      await inject('DELETE', `/api/photos/${id}`);
      refused(await inject('POST', '/api/homes/mock-home/trash/empty', undefined, headers));
      expect((await inject('GET', `/api/photos/${id}`)).statusCode).toBe(200);
    });

    it('still cancels its own photo request', async () => {
      const { id } = await request();
      const res = await inject('POST', `/api/photo-requests/${id}/cancel`, undefined, headers);
      expect(res.statusCode, res.body).toBe(200);
      expect(PhotoRequest.parse(res.json()).status).toBe('cancelled');
    });
  });

  describe('the owner', () => {
    it('deletes and purges a photo and a photo request', async () => {
      const shot = await photo();
      expect((await inject('DELETE', `/api/photos/${shot.id}`, undefined, OWNER)).statusCode).toBe(
        200,
      );
      expect(
        (await inject('POST', `/api/photos/${shot.id}/purge`, undefined, OWNER)).statusCode,
      ).toBe(204);
      const asked = await request();
      expect(
        (await inject('DELETE', `/api/photo-requests/${asked.id}`, undefined, OWNER)).statusCode,
      ).toBe(200);
      expect(
        (await inject('POST', `/api/photo-requests/${asked.id}/purge`, undefined, OWNER))
          .statusCode,
      ).toBe(204);
    });

    it('empties the trash', async () => {
      const { id } = await photo();
      await inject('DELETE', `/api/photos/${id}`, undefined, OWNER);
      const res = await inject('POST', '/api/homes/mock-home/trash/empty', undefined, OWNER);
      expect(res.statusCode, res.body).toBe(200);
      EmptyTrashResponse.parse(res.json());
      expect((await inject('GET', `/api/photos/${id}`)).statusCode).toBe(404);
    });
  });
});
