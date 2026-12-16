import fc from 'fast-check';
import { formatSeed, normalizeSeed, type HomeSeed } from '@my-home/shared';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { seedArb } from '../../../packages/shared/test-fixtures/arbitraries';
import { propertyConfig, propertyTimeout } from '../../../packages/shared/test-fixtures/property';
import { rowsOf } from '../src/db/rows';
import { readHomeFile, seedHomes } from '../src/db/seed';
import { exportSeed, seedChangeCount, syncSeeds } from '../src/db/seed-sync';
import { mockHomeFile, testSeedFiles } from './fixtures';
import { clearUserdata, createTestApp } from './helpers';

describe('any seed, through the seed sync and the export (PGlite)', async () => {
  let ctx: Awaited<ReturnType<typeof createTestApp>>;
  const home = await readHomeFile(mockHomeFile);
  const seeds = seedArb(home);

  beforeAll(async () => {
    ctx = await createTestApp();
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
  const exported = async () => formatSeed(await exportSeed(ctx.database.db, home));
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
});
