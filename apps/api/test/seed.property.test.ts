import * as fc from 'fast-check';
import {
  formatSeed,
  HomeId,
  normalizeSeed,
  UseId,
  type HomeModel,
  type HomeSeed,
} from '@my-home/shared';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { seedArb } from '../../../packages/shared/test-fixtures/arbitraries';
import { propertyConfig, propertyTimeout } from '../../../packages/shared/test-fixtures/property';
import { rowsOf } from '../src/db/rows';
import { readHomeFile, seedHomes } from '../src/db/seed';
import { exportSeed, seedChangeCount, syncSeeds } from '../src/db/seed-sync';
import { syncHomes } from '../src/db/sync';
import { mockHomeFile, testSeedFiles } from './fixtures';
import { clearUserdata, createTestApp } from './helpers';

describe('any seed, through the seed sync and the export (PGlite)', async () => {
  let ctx: Awaited<ReturnType<typeof createTestApp>>;
  const home = await readHomeFile(mockHomeFile);
  const other: HomeModel = { ...home, id: HomeId.parse('other-home'), name: 'Other home' };
  const seeds = seedArb(home);
  const otherSeeds = seedArb(other);

  beforeAll(async () => {
    ctx = await createTestApp();
    await syncHomes(ctx.database.db, { models: [other] });
  });
  afterAll(() => ctx.app.close());

  const fresh = async () => {
    await clearUserdata(ctx);
    await seedHomes(ctx.database.db, { files: testSeedFiles, replace: true });
  };
  const sync = async (seed: HomeSeed) => {
    const report = await syncSeeds(ctx.database.db, [{ model: home, seed }]);
    return seedChangeCount(report.homes[0] ?? { created: [], updated: [], deleted: [] });
  };
  const exported = async (model = home) => formatSeed(await exportSeed(ctx.database.db, model));
  const bothExported = async () => [await exported(home), await exported(other)];
  const historyRows = async () =>
    (
      await rowsOf(
        ctx.database.db,
        sql`select count(*)::int as n from userdata.history`,
        z.object({ n: z.number() }),
      )
    )[0]?.n;

  it(
    'exports what it imported, and a second import changes nothing and writes no history',
    async () => {
      await fc.assert(
        fc.asyncProperty(seeds, async (seed) => {
          await fresh();
          await sync(seed);
          expect(await exported()).toBe(formatSeed(normalizeSeed(seed)));
          const rows = await historyRows();
          expect(await sync(seed)).toBe(0);
          expect(await historyRows()).toBe(rows);
        }),
        propertyConfig('pglite'),
      );
    },
    propertyTimeout(15_000),
  );

  it(
    'converges on the last seed from any seed before it, and brings back what went to the trash',
    async () => {
      await fc.assert(
        fc.asyncProperty(seeds, seeds, async (a, b) => {
          await fresh();
          await sync(a);
          await sync(b);
          expect(await exported()).toBe(formatSeed(normalizeSeed(b)));
          await sync(a);
          expect(await exported()).toBe(formatSeed(normalizeSeed(a)));
        }),
        propertyConfig('pglite'),
      );
    },
    propertyTimeout(15_000),
  );

  it(
    'a note id held by one home is never taken by another, in one batch or one seed after the other',
    async () => {
      const subjects = {
        use: { kind: 'use' as const, id: UseId.parse('souterrain-kitchen-window') },
        type: { kind: 'type' as const, id: 'furniture.bed' },
      };
      const collision = fc.record({
        id: fc.uuid({ version: 4 }),
        kinds: fc.constantFrom(
          ['use', 'use'] as const,
          ['use', 'type'] as const,
          ['type', 'use'] as const,
        ),
        homeFirst: fc.boolean(),
      });
      await fc.assert(
        fc.asyncProperty(seeds, otherSeeds, collision, async (a, b, { id, kinds, homeFirst }) => {
          const claim = (seed: HomeSeed, kind: 'use' | 'type', body: string): HomeSeed => ({
            ...seed,
            notes: [
              ...seed.notes,
              {
                id,
                subject: kind === 'use' ? subjects.use : subjects.type,
                body,
                createdBy: 'owner',
                updatedBy: 'owner',
                createdAt: '2026-01-01T00:00:00.000Z',
                updatedAt: '2026-01-01T00:00:00.000Z',
              },
            ],
          });
          const ofHome = { model: home, seed: claim(a, kinds[0], 'First') };
          const ofOther = { model: other, seed: claim(b, kinds[1], 'Second') };
          const first = homeFirst ? ofHome : ofOther;
          const second = homeFirst ? ofOther : ofHome;
          await fresh();
          const empty = await bothExported();
          await expect(syncSeeds(ctx.database.db, [first, second])).rejects.toThrow(`"${id}"`);
          expect(await bothExported()).toEqual(empty);
          await syncSeeds(ctx.database.db, [first]);
          const held = await bothExported();
          await expect(syncSeeds(ctx.database.db, [second])).rejects.toThrow(`"${id}"`);
          expect(await bothExported()).toEqual(held);
        }),
        propertyConfig('pglite'),
      );
    },
    propertyTimeout(15_000),
  );
});
