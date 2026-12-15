import { HomeId, LevelId, ListPhotosResponse, PlacementId, typeId } from '@my-home/shared';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ColumnValueError } from '../src/db/columns';
import { homeStore } from '../src/db/homes';
import { purgeHome } from '../src/db/purge';
import { homes } from '../src/db/schema';
import { readHomeFile, seedHomes } from '../src/db/seed';
import { syncHomes } from '../src/db/sync';
import { history, openingOverrides, placements } from '../src/db/userdata-schema';
import { mockHomeFile, testSeedFiles } from './fixtures';
import { clearMedia, clearUserdata, createTestApp, testImage, uploadPayload } from './helpers';

const home = HomeId.parse('mock-home');

describe('enum and jsonb columns are parsed when they are read', () => {
  let ctx: Awaited<ReturnType<typeof createTestApp>>;
  beforeAll(async () => {
    ctx = await createTestApp();
  });
  beforeEach(async () => {
    await clearUserdata(ctx);
    await seedHomes(ctx.database.db, { files: testSeedFiles, replace: true });
  });
  afterAll(() => ctx.app.close());

  const failure = async (read: Promise<unknown>) => {
    try {
      await read;
    } catch (err) {
      return err;
    }
    return undefined;
  };

  it('refuses a history row of a use kind this api does not know, and names the table, column and value', async () => {
    await ctx.database.db.execute(
      sql`insert into userdata.history (id, home_id, use_id, use_kind, action, actor, actor_source)
          values ('h-1', 'mock-home', 'souterrain-living-window', 'future', 'update', 'owner', 'default')`,
    );
    const err = await failure(ctx.database.db.select().from(history));
    expect(err).toBeInstanceOf(ColumnValueError);
    expect(err).toMatchObject({ column: 'userdata.history.use_kind', value: 'future' });
    expect(String(err)).toMatch(
      /userdata\.history\.use_kind holds "future": this api cannot read it/,
    );
    const answer = await ctx.app.inject({
      method: 'GET',
      url: '/api/homes/mock-home/uses/souterrain-living-window/history',
    });
    expect(answer.statusCode).toBe(500);
  });

  it('refuses params that are not a JSON object, on read and on write', async () => {
    await ctx.database.db.execute(
      sql`insert into userdata.opening_overrides (home_id, use_id, type_id, params)
          values ('mock-home', 'souterrain-living-window', 'window.casement', '[1, 2]'::jsonb)`,
    );
    const err = await failure(ctx.database.db.select().from(openingOverrides));
    expect(err).toMatchObject({ column: 'userdata.opening_overrides.params', value: [1, 2] });
    expect(String(err)).toMatch(/opening_overrides\.params holds \[1,2\]/);

    const written = await failure(
      ctx.database.db.insert(placements).values({
        homeId: home,
        id: PlacementId.parse('souterrain-bed-9'),
        typeId: typeId('furniture.bed'),
        name: 'Bed',
        levelId: LevelId.parse('souterrain'),
        x: 0,
        z: 0,
        rotationY: 0,
        params: 'wide' as never,
      }),
    );
    expect(String(written)).toMatch(
      /userdata\.placements\.params holds "wide": this api cannot write it/,
    );
    expect(
      await ctx.database.db
        .select()
        .from(placements)
        .where(eq(placements.id, PlacementId.parse('souterrain-bed-9'))),
    ).toEqual([]);
  });

  it('lets a release replace a stored home model this api cannot read', async () => {
    await ctx.database.db.execute(
      sql`update ${homes} set model = ${JSON.stringify({ rooms: 'from a newer branch' })}::jsonb where id = 'mock-home'`,
    );
    expect(String(await failure(ctx.database.db.select().from(homes)))).toMatch(
      /public\.homes\.model holds/,
    );
    const model = await readHomeFile(mockHomeFile);
    const report = await syncHomes(ctx.database.db, { models: [model] });
    expect(report.homes).toMatchObject([{ id: 'mock-home', status: 'replaced' }]);
    const [stored] = await ctx.database.db.select().from(homes).where(eq(homes.id, home));
    expect(stored?.model).toEqual(model);
  });

  it('purges a home whose model this api cannot read', async () => {
    const other = HomeId.parse('other-home');
    await homeStore(ctx.database.db).upsert({ ...(await readHomeFile(mockHomeFile)), id: other });
    await ctx.database.db.execute(
      sql`update ${homes} set model = ${JSON.stringify({ rooms: 'from a newer branch' })}::jsonb where id = ${other}`,
    );
    const purged = await purgeHome(ctx.database.db, other);
    expect(purged.removed['public.homes']).toBe(1);
    expect(
      await ctx.database.db.select({ id: homes.id }).from(homes).where(eq(homes.id, other)),
    ).toEqual([]);
  });

  it('still lists photos linked to a use, and counts uses, when a home model is unreadable', async () => {
    await clearMedia(ctx);
    const upload = await ctx.app.inject({
      method: 'POST',
      url: '/api/homes/mock-home/photos',
      ...(await uploadPayload(
        {
          levelId: LevelId.parse('souterrain'),
          pose: { position: { x: -3, y: -1, z: 2.5 }, yaw: 0.5, pitch: -0.1, fovH: 1.2 },
          subjects: [{ kind: 'use', id: 'souterrain-bedroom-window' }],
        },
        await testImage(),
      )),
    });
    expect(upload.statusCode, upload.body).toBe(201);
    await ctx.database.db.execute(
      sql`update ${homes} set model = ${JSON.stringify({ rooms: 'from a newer branch' })}::jsonb where id = 'mock-home'`,
    );
    const listed = await ctx.app.inject({ method: 'GET', url: '/api/homes/mock-home/photos' });
    expect(listed.statusCode, listed.body).toBe(200);
    expect(ListPhotosResponse.parse(listed.json()).items[0]?.subjects).toMatchObject([
      { kind: 'use', id: 'souterrain-bedroom-window', status: 'missing' },
    ]);
    const usage = await ctx.app.inject({ method: 'GET', url: '/api/catalog/usage' });
    expect(usage.statusCode, usage.body).toBe(200);
  });

  it('reads values it knows as their types', async () => {
    await ctx.database.db.insert(history).values({
      id: 'h-2',
      homeId: home,
      useId: 'souterrain-bed-1',
      useKind: 'placement',
      action: 'update',
      actor: 'agent',
      actorSource: 'declared',
      before: null,
      after: null,
    });
    expect(await ctx.database.db.select().from(history)).toMatchObject([
      { useKind: 'placement', action: 'update', actor: 'agent', actorSource: 'declared' },
    ]);
  });
});
