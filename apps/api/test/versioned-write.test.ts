import {
  Conflict,
  Gone,
  HomeSettings,
  ListHistoryResponse,
  ListPlacementsResponse,
  OpeningOverride,
  Placement,
  typeId,
} from '@my-home/shared';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { conflict, gone } from '../src/core/errors';
import { homeStore, requireHome } from '../src/db/homes';
import { readHomeFile, seedHomes } from '../src/db/seed';
import { history, openingOverrides } from '../src/db/userdata-schema';
import {
  atomically,
  lockRows,
  snapshot,
  versionedWrite,
  writeLocked,
  type VersionedWrite,
} from '../src/write';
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
    expect(Conflict.parse(answers.find((r) => r.statusCode === 409)?.json())).toMatchObject({
      currentVersion: 1,
      conflicts: ['version'],
    });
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
    expect(Conflict.parse(stale.json())).toMatchObject({
      currentVersion: 0,
      conflicts: ['version'],
    });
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
          typeId: typeId('window.casement'),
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
          typeId: typeId('window.casement'),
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

  const overrideRow = and(
    eq(openingOverrides.homeId, HomeId.parse('mock-home')),
    eq(openingOverrides.useId, use),
  );
  if (!overrideRow) throw new Error('Two conditions make one condition.');
  const firstOverride = (sashes: number) => ({
    insert: {
      homeId: HomeId.parse('mock-home'),
      useId: use,
      typeId: typeId('window.casement'),
      params: { sashes },
    },
  });
  const overrideWrite = (
    write: Partial<VersionedWrite<typeof ctx.database.db, typeof openingOverrides>>,
  ) =>
    versionedWrite(ctx.database.db, {
      table: openingOverrides,
      row: overrideRow,
      expected: 0,
      words: { is: 'the override is', was: 'the override was' },
      within: (tx) => requireHome(tx, HomeId.parse('mock-home')),
      absent: 'first write',
      change: () => firstOverride(2),
      record: async () => undefined,
      ...write,
    });

  it('asks its check before it compares versions, and writes nothing when the check refuses', async () => {
    expect((await put(0, 2)).statusCode).toBe(200);
    const seen: number[] = [];
    const refused = overrideWrite({
      expected: 7,
      check: (current) => {
        seen.push(current.version);
        throw conflict('held elsewhere', { currentVersion: current.version, conflicts: ['held'] });
      },
      change: () => ({ set: { params: { sashes: 9 } } }),
    });
    await expect(refused).rejects.toMatchObject({
      statusCode: 409,
      body: { currentVersion: 1, conflicts: ['held'] },
    });
    expect(seen).toEqual([1]);
    expect(await stored()).toMatchObject([{ version: 1, params: { sashes: 2 } }]);
    expect(await entries()).toHaveLength(1);
  });

  it('never asks its check about a row that is not there yet', async () => {
    let asked = 0;
    const row = await overrideWrite({ check: () => void asked++ });
    expect(row).toMatchObject({ version: 1 });
    expect(asked).toBe(0);
  });

  it('stamps an update with the time it is given, and says which version is stale', async () => {
    expect((await put(0, 2)).statusCode).toBe(200);
    const at = new Date('2030-01-02T03:04:05.000Z');
    const row = await atomically(ctx.database.db, async (tx) => {
      const [current] = await lockRows(tx, openingOverrides, overrideRow);
      return writeLocked(tx, {
        table: openingOverrides,
        row: overrideRow,
        words: { is: 'the override is', was: 'the override was' },
        record: async () => undefined,
        current,
        change: { set: { params: { sashes: 4 } } },
        at,
      });
    });
    expect(row).toMatchObject({ version: 2, updatedAt: at });
    await expect(overrideWrite({ expected: 1 })).rejects.toMatchObject({
      statusCode: 409,
      message: 'Version 1 is stale: the override is at version 2; reload and retry',
    });
    await expect(overrideWrite({ expected: 3 })).rejects.toMatchObject({
      body: { currentVersion: 2, conflicts: ['version'] },
    });
  });

  it('writes on top of any version when no version is expected', async () => {
    expect((await put(0, 2)).statusCode).toBe(200);
    expect((await put(1, 3)).statusCode).toBe(200);
    let recorded = 0;
    const row = await overrideWrite({
      expected: undefined,
      check: () => undefined,
      change: () => ({ set: { params: { sashes: 5 } } }),
      record: async () => void recorded++,
    });
    expect(row).toMatchObject({ version: 3, params: { sashes: 5 } });
    expect(recorded).toBe(1);
  });

  it('writes neither a version nor history for a change that is the same', async () => {
    expect((await put(0, 2)).statusCode).toBe(200);
    let recorded = 0;
    const row = await overrideWrite({
      expected: 1,
      change: () => ({ same: true }),
      record: async () => void recorded++,
    });
    expect(row).toMatchObject({ version: 1, params: { sashes: 2 } });
    expect(recorded).toBe(0);
    expect(await entries()).toHaveLength(1);
  });

  it('reads a snapshot that cannot write', async () => {
    const writing = snapshot(ctx.database.db, (tx) =>
      tx.insert(openingOverrides).values(firstOverride(2).insert),
    );
    let failure: unknown;
    try {
      await writing;
    } catch (err) {
      failure = err;
    }
    const cause = failure instanceof Error ? failure.cause : undefined;
    expect(cause instanceof Error ? cause.message : cause).toMatch(/read-only transaction/);
    expect(await stored()).toEqual([]);
  });

  it.skipIf(!process.env.DATABASE_URL)(
    'reads one consistent snapshot while another connection writes (Postgres only: PGlite runs one transaction at a time, so the outside write would wait for the snapshot)',
    async () => {
      expect((await put(0, 2)).statusCode).toBe(200);
      const versions = await snapshot(ctx.database.db, async (tx) => {
        const read = async () =>
          (await tx.select().from(openingOverrides).where(overrideRow)).map((r) => r.version);
        const before = await read();
        expect((await put(1, 3)).statusCode).toBe(200);
        return [before, await read()];
      });
      expect(versions).toEqual([[1], [1]]);
      expect(await stored()).toMatchObject([{ version: 2 }]);
    },
  );

  it.skipIf(!process.env.DATABASE_URL)(
    'tells the loser of two first writes that read before either inserted (Postgres only: PGlite runs one transaction at a time, so both could never read first)',
    async () => {
      const gate = () => {
        let open = () => {};
        const opened = new Promise<void>((resolve) => {
          open = resolve;
        });
        return { open: () => open(), opened };
      };
      const a = gate();
      const b = gate();
      let recorded = 0;
      const racer = (
        mine: ReturnType<typeof gate>,
        theirs: ReturnType<typeof gate>,
        sashes: number,
      ) =>
        overrideWrite({
          change: async () => {
            mine.open();
            await theirs.opened;
            return firstOverride(sashes);
          },
          record: async () => void recorded++,
        });
      const answers = await Promise.allSettled([racer(a, b, 2), racer(b, a, 3)]);
      expect(answers.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
      const lost = answers.find((r) => r.status === 'rejected');
      expect(lost?.reason).toMatchObject({
        statusCode: 409,
        body: { currentVersion: 1, conflicts: ['version'] },
      });
      expect(String(lost?.reason)).toMatch(/just created/);
      expect(recorded).toBe(1);
      expect(await stored()).toMatchObject([{ version: 1 }]);
    },
  );

  it('keeps an undo and a write that race each other consistent', async () => {
    expect((await put(0, 2)).statusCode).toBe(200);
    expect((await put(1, 3)).statusCode).toBe(200);
    const [latest] = await entries();
    const answers = await Promise.all([
      inject('POST', `/api/homes/mock-home/uses/${use}/history/${latest!.id}/undo`),
      put(2, 1),
    ]);
    expect(answers.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    const undone = answers[0].statusCode === 200;
    const lost = Conflict.parse(answers.find((r) => r.statusCode === 409)?.json());
    if (undone) expect(lost.conflicts).toEqual(['version']);
    else expect(lost.conflicts).toEqual([expect.stringMatching(/changed again later/)]);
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
            typeId: typeId('furniture.bed'),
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
      const updated = answers[0].statusCode === 200;
      expect(Conflict.parse(answers.find((r) => r.statusCode === 409)?.json())).toMatchObject({
        currentVersion: 2,
        conflicts: [updated ? 'version' : 'removed'],
      });
      const now = await read(bed.id);
      expect(now.version).toBe(2);
      expect(now.trash === null).toBe(updated);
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
      const undone = answers[0].statusCode === 200;
      const lost = Conflict.parse(answers.find((r) => r.statusCode === 409)?.json());
      if (undone) expect(lost.conflicts).toEqual(['version']);
      else expect(lost.conflicts).toEqual([expect.stringMatching(/changed again later/)]);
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
