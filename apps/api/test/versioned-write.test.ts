import {
  Conflict,
  Gone,
  HomeSettings,
  ListHistoryResponse,
  ListPlacementsResponse,
  OpeningOverride,
  Placement,
} from '@my-home/shared';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { gone } from '../src/core/errors';
import { homeStore, requireHome } from '../src/db/homes';
import { readHomeFile, seedHomes } from '../src/db/seed';
import { history, openingOverrides } from '../src/db/userdata-schema';
import { versionedWrite } from '../src/write';
import { mockHomeFile, testSeedFiles } from './fixtures';
import { clearUserdata, createTestApp, injector } from './helpers';
import { HomeId } from '@my-home/shared';

const use = 'souterrain-living-window';
const overrides = (home: string) => `/api/homes/${home}/opening-overrides`;
const settings = '/api/homes/mock-home/settings';

describe('a versioned write', () => {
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

  const put = (version: number, sashes: number, home = 'mock-home') =>
    inject('PUT', `${overrides(home)}/${use}`, { version, params: { sashes } });
  const stored = async (home = 'mock-home') =>
    ctx.database.db
      .select()
      .from(openingOverrides)
      .where(and(eq(openingOverrides.homeId, HomeId.parse(home)), eq(openingOverrides.useId, use)));
  const entries = async (useId = use) =>
    ListHistoryResponse.parse(
      (await inject('GET', `/api/homes/mock-home/uses/${useId}/history`)).json(),
    ).items;

  it('lets one of two concurrent first writes win, and tells the other of the conflict', async () => {
    const answers = await Promise.all([put(0, 2), put(0, 3)]);
    expect(answers.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    const won = OpeningOverride.parse(answers.find((r) => r.statusCode === 200)!.json());
    expect(Conflict.parse(answers.find((r) => r.statusCode === 409)!.json())).toMatchObject({
      kind: 'conflict',
      currentVersion: 1,
      conflicts: ['version'],
    });
    expect(await stored()).toMatchObject([{ version: 1, params: won.params }]);
    expect(await entries()).toHaveLength(1);
  });

  it('does the same for the first write of the settings of a home', async () => {
    const declination = (value: number) => ({
      version: 0,
      magneticDeclination: { value, source: 'measured' },
    });
    const answers = await Promise.all([
      inject('PUT', settings, declination(3)),
      inject('PUT', settings, declination(4)),
    ]);
    expect(answers.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    const won = HomeSettings.parse(answers.find((r) => r.statusCode === 200)!.json());
    expect(HomeSettings.parse((await inject('GET', settings)).json())).toEqual(won);
    expect(won.version).toBe(1);
  });

  it('lets one of two concurrent updates of one version win', async () => {
    expect((await put(0, 2)).statusCode).toBe(200);
    const answers = await Promise.all([put(1, 3), put(1, 1)]);
    expect(answers.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    const won = OpeningOverride.parse(answers.find((r) => r.statusCode === 200)!.json());
    expect(Conflict.parse(answers.find((r) => r.statusCode === 409)!.json())).toMatchObject({
      currentVersion: 2,
      conflicts: ['version'],
    });
    expect(await stored()).toMatchObject([{ version: 2, params: won.params }]);
    expect(await entries()).toHaveLength(2);
  });

  it('refuses a write to a home that is not there, and never reads the row of another home', async () => {
    expect((await put(0, 2)).statusCode).toBe(200);
    const before = await stored();

    const nowhere = await put(1, 3, 'nope');
    expect(nowhere.statusCode).toBe(404);
    expect(Gone.parse(nowhere.json())).toMatchObject({ kind: 'gone' });

    const model = await readHomeFile(mockHomeFile);
    await homeStore(ctx.database.db).upsert({ ...model, id: HomeId.parse('other-home') });
    const stale = await put(1, 3, 'other-home');
    expect(stale.statusCode).toBe(409);
    expect(Conflict.parse(stale.json())).toMatchObject({ currentVersion: 0 });
    expect(await stored('other-home')).toEqual([]);
    expect(await stored()).toEqual(before);

    const written = versionedWrite(ctx.database.db, {
      table: openingOverrides,
      row: and(
        eq(openingOverrides.homeId, HomeId.parse('gone-home')),
        eq(openingOverrides.useId, use),
      )!,
      expected: 0,
      words: { is: 'the override is', was: 'the override was' },
      within: (tx) => requireHome(tx, HomeId.parse('gone-home')),
      absent: 'first write',
      change: () => ({
        insert: {
          homeId: HomeId.parse('gone-home'),
          useId: use,
          typeId: 'window.casement',
          params: {},
        },
      }),
      record: async () => undefined,
    });
    await expect(written).rejects.toMatchObject({ statusCode: 404 });
    expect(await stored('gone-home')).toEqual([]);
  });

  it('refuses a row that is not there when the store says a first write is none', async () => {
    const written = versionedWrite(ctx.database.db, {
      table: openingOverrides,
      row: and(
        eq(openingOverrides.homeId, HomeId.parse('mock-home')),
        eq(openingOverrides.useId, use),
      )!,
      expected: undefined,
      words: { is: 'the override is', was: 'the override was' },
      within: (tx) => requireHome(tx, HomeId.parse('mock-home')),
      absent: () => gone('No override yet'),
      change: () => ({ set: { params: {} } }),
      record: async () => undefined,
    });
    await expect(written).rejects.toMatchObject({ statusCode: 404, message: 'No override yet' });
  });

  it('takes the write back when its history row fails', async () => {
    const written = versionedWrite(ctx.database.db, {
      table: openingOverrides,
      row: and(
        eq(openingOverrides.homeId, HomeId.parse('mock-home')),
        eq(openingOverrides.useId, use),
      )!,
      expected: 0,
      words: { is: 'the override is', was: 'the override was' },
      within: (tx) => requireHome(tx, HomeId.parse('mock-home')),
      absent: 'first write',
      change: () => ({
        insert: {
          homeId: HomeId.parse('mock-home'),
          useId: use,
          typeId: 'window.casement',
          params: {},
        },
      }),
      record: async () => {
        throw new Error('no history');
      },
    });
    await expect(written).rejects.toThrow('no history');
    expect(await stored()).toEqual([]);
  });

  it('keeps an undo and a write that race each other consistent', async () => {
    expect((await put(0, 2)).statusCode).toBe(200);
    expect((await put(1, 3)).statusCode).toBe(200);
    const [latest] = await entries();
    const answers = await Promise.all([
      inject('POST', `/api/homes/mock-home/uses/${use}/history/${latest!.id}/undo`),
      put(2, 1),
    ]);
    expect(answers.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    expect(Conflict.parse(answers.find((r) => r.statusCode === 409)!.json()).kind).toBe('conflict');
    const [row] = await stored();
    expect(row!.version).toBe(3);
    expect(row!.params).toEqual(answers[0].statusCode === 200 ? { sashes: 2 } : { sashes: 1 });
    const rows = await ctx.database.db.select().from(history).where(eq(history.useId, use));
    expect(rows).toHaveLength(3);
  });

  describe('of a placement', () => {
    const base = '/api/homes/mock-home/placements';
    const place = async () =>
      Placement.parse(
        (
          await inject('POST', base, {
            typeId: 'furniture.bed',
            levelId: 'souterrain',
            position: { x: -3, z: 2.5 },
          })
        ).json(),
      );
    const patch = (id: string, version: number, width: number) =>
      inject('PATCH', `${base}/${id}`, { version, params: { width } });
    const read = async (id: string) =>
      ListPlacementsResponse.parse(
        (await inject('GET', `${base}?include=removed`)).json(),
      ).items.find((p) => p.id === id)!;

    it('gives two placements made at once two ids', async () => {
      const [a, b] = await Promise.all([place(), place()]);
      expect(a.id).not.toBe(b.id);
      expect(a.name).not.toBe('');
    });

    it('lets one of two concurrent updates of one version win', async () => {
      const bed = await place();
      const answers = await Promise.all([patch(bed.id, 1, 1.8), patch(bed.id, 1, 2)]);
      expect(answers.map((r) => r.statusCode).sort()).toEqual([200, 409]);
      expect(Conflict.parse(answers.find((r) => r.statusCode === 409)!.json())).toMatchObject({
        currentVersion: 2,
        conflicts: ['version'],
      });
      expect((await read(bed.id)).version).toBe(2);
      expect(await entries(bed.id)).toHaveLength(2);
    });

    it('lets one of an update and a removal of one version win', async () => {
      const bed = await place();
      const answers = await Promise.all([
        patch(bed.id, 1, 1.8),
        inject('DELETE', `${base}/${bed.id}?version=1`),
      ]);
      expect(answers.map((r) => r.statusCode).sort()).toEqual([200, 409]);
      const now = await read(bed.id);
      expect(now.version).toBe(2);
      expect(now.removedAt === null).toBe(answers[0].statusCode === 200);
      expect(await entries(bed.id)).toHaveLength(2);
    });

    it('keeps an undo and an update that race each other consistent', async () => {
      const bed = await place();
      expect((await patch(bed.id, 1, 1.8)).statusCode).toBe(200);
      const [resize] = await entries(bed.id);
      const answers = await Promise.all([
        inject('POST', `/api/homes/mock-home/uses/${bed.id}/history/${resize!.id}/undo`),
        patch(bed.id, 2, 2),
      ]);
      expect(answers.map((r) => r.statusCode).sort()).toEqual([200, 409]);
      const now = await read(bed.id);
      expect(now.version).toBe(3);
      expect(now.params).toEqual(answers[0].statusCode === 200 ? {} : { width: 2 });
      expect(await entries(bed.id)).toHaveLength(3);
    });

    it('refuses a placement of another home by its id', async () => {
      const bed = await place();
      const model = await readHomeFile(mockHomeFile);
      await homeStore(ctx.database.db).upsert({ ...model, id: HomeId.parse('other-home') });
      const foreign = await inject('PATCH', `/api/homes/other-home/placements/${bed.id}`, {
        version: 1,
        params: { width: 1.8 },
      });
      expect(foreign.statusCode).toBe(404);
      expect(Gone.parse(foreign.json()).kind).toBe('gone');
      expect((await read(bed.id)).version).toBe(1);
    });
  });
});
