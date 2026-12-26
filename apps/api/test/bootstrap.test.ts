import { ApiError, BootstrapResponse, bootstrapUrl } from '@my-home/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { homes } from '../src/db/schema';
import { seedHomes } from '../src/db/seed';
import { testSeedFiles } from './fixtures';
import { clearUserdata, createTestApp, injector } from './helpers';

describe('the bootstrap of the first view', () => {
  let ctx: Awaited<ReturnType<typeof createTestApp>>;
  let inject: ReturnType<typeof injector>;
  beforeAll(async () => {
    ctx = await createTestApp();
    inject = injector(ctx);
  });
  beforeEach(async () => {
    await clearUserdata(ctx);
    await seedHomes(ctx.database.db, { files: testSeedFiles, replace: true });
  });
  afterAll(() => ctx.app.close());

  const json = async (url: string) => {
    const answer = await inject('GET', url);
    expect(answer.statusCode, answer.body).toBe(200);
    return answer.json() as unknown;
  };

  it('answers with what the four requests it replaces answer', async () => {
    await inject('PUT', '/api/homes/mock-home/opening-overrides/souterrain-kitchen-window', {
      version: 0,
      params: { sashes: 2 },
    });
    const body = BootstrapResponse.parse(await json(bootstrapUrl('mock-home')));
    expect({ items: body.homes }).toEqual(await json('/api/homes'));
    expect(body.home?.model).toEqual(await json('/api/homes/mock-home'));
    expect({ items: body.home?.openingOverrides }).toEqual(
      await json('/api/homes/mock-home/opening-overrides'),
    );
    expect(body.home?.openingOverrides).toHaveLength(1);
    expect({ items: body.home?.placements }).toEqual(
      await json('/api/homes/mock-home/placements?include=removed'),
    );
  });

  it('opens the first home of the list when none is named', async () => {
    const body = BootstrapResponse.parse(await json(bootstrapUrl()));
    expect(body.homes.length).toBeGreaterThan(0);
    expect(body.home?.model.id).toBe(body.homes[0]?.id);
  });

  it('sends the placements with the removed ones, as the viewer asks for them', async () => {
    const placed = await inject('POST', '/api/homes/mock-home/placements', {
      typeId: 'furniture.bed',
      levelId: 'souterrain',
      position: { x: -3, z: 2.5 },
      rotationY: 0,
    });
    expect(placed.statusCode, placed.body).toBe(201);
    const all = BootstrapResponse.parse(await json(bootstrapUrl('mock-home'))).home?.placements;
    const first = all?.[0];
    if (!first) throw new Error('the placement is not in the bootstrap');
    const removed = await inject(
      'DELETE',
      `/api/homes/mock-home/placements/${first.id}?version=${first.version}`,
    );
    expect(removed.statusCode, removed.body).toBe(200);
    const after = BootstrapResponse.parse(await json(bootstrapUrl('mock-home'))).home?.placements;
    expect(after).toHaveLength(all.length);
    expect(after?.find((placement) => placement.id === first.id)?.trash?.removedAt).toBeTruthy();
  });

  it('is gone for a home that does not exist', async () => {
    const answer = await inject('GET', bootstrapUrl('no-such-home'));
    expect(answer.statusCode).toBe(404);
    expect(ApiError.parse(answer.json()).message).toContain('no-such-home');
  });

  it('refuses a home id that is not one', async () => {
    expect((await inject('GET', `${bootstrapUrl()}?home=Not%20An%20Id`)).statusCode).toBe(400);
  });

  it('answers with an empty list and no home when there is none', async () => {
    await ctx.database.db.delete(homes);
    expect(BootstrapResponse.parse(await json(bootstrapUrl()))).toEqual({ homes: [] });
  });
});
