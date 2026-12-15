import { HomeId, HomeSeed, PlacementId, SEED_SCHEMA_VERSION } from '@my-home/shared';
import { and, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { accessStore } from '../src/db/access';
import { events, grants } from '../src/db/access-schema';
import { homeStore } from '../src/db/homes';
import { runRelease } from '../src/db/release';
import { homes } from '../src/db/schema';
import { readHomeFile, seedHomes } from '../src/db/seed';
import { syncSeeds } from '../src/db/seed-sync';
import { history, notes, openingOverrides, placements } from '../src/db/userdata-schema';
import { rowsOf } from '../src/db/rows';
import { mockHomeFile, testSeedFiles } from './fixtures';
import { clearAccess, clearUserdata, createTestApp } from './helpers';

const home = HomeId.parse('mock-home');
const SEEDED_NOTE = '5c6f0a52-6a0f-4a57-9d55-0f3a5a1d2e21';
const DROPPED_NOTE = '5c6f0a52-6a0f-4a57-9d55-0f3a5a1d2e22';
const AT = '2026-01-01T00:00:00.000Z';

const seed = HomeSeed.parse({
  schemaVersion: SEED_SCHEMA_VERSION,
  homeId: 'mock-home',
  placements: [
    {
      id: 'souterrain-bed-1',
      typeId: 'furniture.bed',
      name: 'Bed',
      levelId: 'souterrain',
      position: { x: -3, z: 2.5 },
      rotationY: 0,
      params: {},
    },
  ],
  openingOverrides: [
    { useId: 'souterrain-living-window', typeId: 'window.casement', params: { sashes: 2 } },
  ],
  notes: [
    {
      id: SEEDED_NOTE,
      subject: { kind: 'use', id: 'souterrain-bed-1' },
      body: 'from the seed',
      createdBy: 'owner',
      updatedBy: 'owner',
      createdAt: AT,
      updatedAt: AT,
    },
  ],
});

describe('a stored row this api cannot read', () => {
  let ctx: Awaited<ReturnType<typeof createTestApp>>;
  beforeAll(async () => {
    ctx = await createTestApp();
  });
  beforeEach(async () => {
    await clearUserdata(ctx);
    await clearAccess(ctx);
    await seedHomes(ctx.database.db, { files: testSeedFiles, replace: true });
  });
  afterAll(() => ctx.app.close());

  const unreadableModel = (id: string) =>
    ctx.database.db.execute(
      sql`update ${homes} set model = ${JSON.stringify({ rooms: 'from a newer branch' })}::jsonb where id = ${id}`,
    );
  const sync = async () =>
    syncSeeds(ctx.database.db, [{ model: await readHomeFile(mockHomeFile), seed }]);
  const historyOf = (useId: string) =>
    ctx.database.db
      .select({ action: history.action, before: history.before, after: history.after })
      .from(history)
      .where(eq(history.useId, useId));

  it('is replaced by a release that ships the home', async () => {
    await unreadableModel('mock-home');
    const report = await runRelease(
      ctx.database,
      {
        resetPublic: false,
        allowDatabaseReset: false,
        homeFiles: [mockHomeFile],
        purgeHomes: [],
        userdataTrashRetentionDays: 30,
      },
      { info: () => {}, warn: () => {} },
    );
    expect(report.homes).toMatchObject([{ id: 'mock-home', status: 'replaced' }]);
    const [stored] = await ctx.database.db.select().from(homes).where(eq(homes.id, home));
    expect(stored?.model).toEqual(await readHomeFile(mockHomeFile));
  });

  it('is replaced by a home replace', async () => {
    await unreadableModel('mock-home');
    const model = await readHomeFile(mockHomeFile);
    expect(await homeStore(ctx.database.db).upsert(model)).toBe('replaced');
    expect(await homeStore(ctx.database.db).get(home)).toEqual(model);
  });

  it('as a placement is replaced by the seed, or removed when the seed drops it, with no state made up', async () => {
    for (const id of ['souterrain-bed-1', 'souterrain-bed-9']) {
      await ctx.database.db.execute(
        sql`insert into userdata.placements (home_id, id, type_id, name, level_id, x, z, rotation_y, mounting)
            values ('mock-home', ${id}, 'furniture.bed', 'Bed', 'souterrain', -3, 2.5, 0, 'hanging')`,
      );
    }
    const report = await sync();
    expect(report.homes[0]?.placements).toMatchObject({
      updated: ['souterrain-bed-1'],
      removed: ['souterrain-bed-9'],
    });
    const [kept] = await ctx.database.db
      .select()
      .from(placements)
      .where(
        and(eq(placements.homeId, home), eq(placements.id, PlacementId.parse('souterrain-bed-1'))),
      );
    expect(kept).toMatchObject({ mounting: 'floor', version: 2, removedAt: null });
    expect(await historyOf('souterrain-bed-1')).toMatchObject([
      { action: 'update', before: null, after: { mounting: 'floor', removed: false } },
    ]);
    expect(await historyOf('souterrain-bed-9')).toEqual([
      { action: 'remove', before: null, after: null },
    ]);
    expect(
      await rowsOf(
        ctx.database.db,
        sql`select removed_at is not null as gone, version from userdata.placements where id = 'souterrain-bed-9'`,
        z.object({ gone: z.boolean(), version: z.number() }),
      ),
    ).toEqual([{ gone: true, version: 2 }]);
  });

  it('as an opening override is replaced by the seed, or cleared when the seed drops it', async () => {
    for (const useId of ['souterrain-living-window', 'souterrain-kitchen-window']) {
      await ctx.database.db.execute(
        sql`insert into userdata.opening_overrides (home_id, use_id, type_id, params)
            values ('mock-home', ${useId}, 'window.casement', '[1, 2]'::jsonb)`,
      );
    }
    const report = await sync();
    expect(report.homes[0]?.openingOverrides).toEqual({
      set: ['souterrain-living-window'],
      cleared: ['souterrain-kitchen-window'],
    });
    expect(
      await ctx.database.db
        .select({ useId: openingOverrides.useId, params: openingOverrides.params })
        .from(openingOverrides)
        .orderBy(openingOverrides.useId),
    ).toEqual([
      { useId: 'souterrain-kitchen-window', params: {} },
      { useId: 'souterrain-living-window', params: { sashes: 2 } },
    ]);
    expect(await historyOf('souterrain-living-window')).toMatchObject([
      { action: 'update', before: null, after: { params: { sashes: 2 } } },
    ]);
  });

  it('as a note is replaced by the seed, or deleted when the seed drops it', async () => {
    for (const id of [SEEDED_NOTE, DROPPED_NOTE]) {
      await ctx.database.db.execute(
        sql`insert into userdata.notes (id, home_id, subject_kind, subject_id, body, created_by, updated_by)
            values (${id}, 'mock-home', 'use', 'souterrain-bed-1', 'stored', 'robot', 'robot')`,
      );
    }
    const report = await sync();
    expect(report.homes[0]?.notes).toEqual({
      created: [],
      updated: [SEEDED_NOTE],
      deleted: [DROPPED_NOTE],
    });
    const [kept] = await ctx.database.db.select().from(notes).where(eq(notes.id, SEEDED_NOTE));
    expect(kept).toMatchObject({ body: 'from the seed', createdBy: 'owner', deletedAt: null });
  });

  it('as a grant of an unknown kind is purged once it is old, and its deletion is logged', async () => {
    await ctx.database.db.execute(
      sql`insert into access.grants (id, kind, name, granted_as, scopes, resource, revoked_at)
          values ('grant-future', 'future', 'from a newer branch', 'owner', '["home:read"]'::jsonb,
                  'https://home.test/api/mcp', now() - interval '400 days')`,
    );
    const store = accessStore(ctx.database.db, {
      resource: 'https://home.test/api/mcp',
      retentionDays: 30,
    });
    expect(await store.purge()).toMatchObject({ grants: 1 });
    expect(await ctx.database.db.select({ id: grants.id }).from(grants)).toEqual([]);
    expect(
      await rowsOf(
        ctx.database.db,
        sql`select action, kind from ${events} where grant_id = 'grant-future'`,
        z.object({ action: z.string(), kind: z.string() }),
      ),
    ).toEqual([{ action: 'deleted', kind: 'future' }]);
  });
});
