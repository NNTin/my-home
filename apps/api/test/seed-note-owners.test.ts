import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Conflict, HomeId, HomeSeed, LevelId, Note, SeedSyncReport, typeId } from '@my-home/shared';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { runRelease, type ReleaseLog } from '../src/db/release';
import { rowsOf } from '../src/db/rows';
import { homes } from '../src/db/schema';
import { readHomeFile, seedHomes } from '../src/db/seed';
import { notes, placements } from '../src/db/userdata-schema';
import { mockHomeFile, testSeedFiles } from './fixtures';
import { clearUserdata, createTestApp, injector } from './helpers';

const mockHome = await readHomeFile(mockHomeFile);
const agent = { 'x-my-home-actor': 'agent' };

describe('a note id across homes in the seed', () => {
  let ctx: Awaited<ReturnType<typeof createTestApp>>;
  let inject: ReturnType<typeof injector>;
  let lines: { info: string[]; warn: string[] };
  const log: ReleaseLog = {
    info: (line) => lines.info.push(line),
    warn: (line) => lines.warn.push(line),
  };
  const release = (folder: string) =>
    runRelease(
      ctx.database,
      {
        resetPublic: false,
        allowDatabaseReset: false,
        homeFiles: undefined,
        purgeHomes: [],
        userdataTrashRetentionDays: 30,
      },
      log,
      folder,
    );
  const exported = async (homeId: string) => {
    const res = await inject('GET', `/api/homes/${homeId}/seed`);
    expect(res.statusCode, res.body).toBe(200);
    return res.body;
  };

  beforeAll(async () => {
    ctx = await createTestApp();
    inject = injector(ctx);
  });
  afterAll(() => ctx.app.close());

  const NOTE = '0d5e3c1a-2b4f-4c6d-8e9f-a1b2c3d4e5f6';
  const AT = '2026-01-01T00:00:00.000Z';
  const WINDOW = 'souterrain-kitchen-window';
  const otherHome = { ...mockHome, id: HomeId.parse('other-home'), name: 'Other home' };
  const note = (subject: { kind: 'use' | 'type'; id: string }, body: string) => ({
    id: NOTE,
    subject,
    body,
    createdBy: 'owner',
    updatedBy: 'owner',
    createdAt: AT,
    updatedAt: AT,
  });
  const onWindow = (body: string) => note({ kind: 'use', id: WINDOW }, body);
  const onType = (body: string) => note({ kind: 'type', id: 'window.casement' }, body);
  const chair = {
    id: 'souterrain-chair-1',
    typeId: typeId('furniture.chair'),
    name: 'Living room · Chair',
    levelId: LevelId.parse('souterrain'),
    position: { x: -2.8, z: -1.5 },
    rotationY: 0,
    params: {},
  };
  const seedOf = (homeId: string, seedNotes: unknown[], seedPlacements: unknown[] = []) => ({
    schemaVersion: 1,
    homeId,
    placements: seedPlacements,
    openingOverrides: [],
    notes: seedNotes,
  });
  const put = (homeId: string, seed: unknown) =>
    inject('PUT', `/api/homes/${homeId}/seed`, seed, agent);
  const stored = (id = NOTE) => ctx.database.db.select().from(notes).where(eq(notes.id, id));
  const rawNote = () =>
    rowsOf(
      ctx.database.db,
      sql`select home_id, subject_kind, body, created_by, deleted_at from userdata.notes where id = ${NOTE}`,
      z.object({
        home_id: z.string().nullable(),
        subject_kind: z.string(),
        body: z.string(),
        created_by: z.string(),
        deleted_at: z.unknown(),
      }),
    );
  const folderWith = async (files: Record<string, unknown>) => {
    const dir = await mkdtemp(join(tmpdir(), 'my-home-seed-'));
    for (const [name, json] of Object.entries(files)) {
      await writeFile(join(dir, name), JSON.stringify(json));
    }
    return dir;
  };
  const twoHomes = (mockSeed: unknown, otherSeed: unknown) =>
    folderWith({
      'mock-home.json': mockHome,
      'mock-home.seed.json': mockSeed,
      'other-home.json': otherHome,
      'other-home.seed.json': otherSeed,
    });
  const homeIds = async () =>
    (await ctx.database.db.select({ id: homes.id }).from(homes)).map((h) => h.id).sort();
  const failure = (run: Promise<unknown>) =>
    run.then(
      () => undefined,
      (err: unknown) => (err instanceof Error ? err.message : String(err)),
    );

  beforeEach(async () => {
    lines = { info: [], warn: [] };
    await ctx.database.db.delete(homes);
    await clearUserdata(ctx);
    await seedHomes(ctx.database.db, { files: testSeedFiles });
    const imported = await inject('POST', '/api/homes/import', otherHome);
    expect(imported.statusCode, imported.body).toBe(201);
  });

  it.each([
    ['mock-home', 'other-home', false],
    ['other-home', 'mock-home', false],
    ['mock-home', 'other-home', true],
    ['other-home', 'mock-home', true],
  ])(
    'a use note of %s is not taken by the seed of %s (deleted: %s)',
    async (owner, claimant, deleted) => {
      expect((await put(owner, seedOf(owner, [onWindow('Kept body')]))).statusCode).toBe(200);
      if (deleted) {
        await ctx.database.db
          .update(notes)
          .set({ deletedAt: new Date(AT) })
          .where(eq(notes.id, NOTE));
      }
      const before = await stored();
      expect(before).toMatchObject([{ homeId: owner, body: 'Kept body' }]);
      const res = await put(claimant, seedOf(claimant, [onWindow('Claimed body')]));
      expect(res.statusCode, res.body).toBe(409);
      const refused = Conflict.parse(res.json());
      expect(refused.conflicts).toEqual([NOTE]);
      expect(refused.message).toBe(
        `Note "${NOTE}" belongs to home "${owner}": the seed of home "${claimant}" cannot take it`,
      );
      expect(await stored()).toEqual(before);
      expect(HomeSeed.parse(JSON.parse(await exported(claimant))).notes).toEqual([]);
    },
  );

  it('a home updates its own note from its seed, and a repeat import changes nothing', async () => {
    expect((await put('mock-home', seedOf('mock-home', [onWindow('First')]))).statusCode).toBe(200);
    const updated = await put('mock-home', seedOf('mock-home', [onWindow('Second')]));
    expect(SeedSyncReport.parse(updated.json()).homes[0]?.notes.updated).toEqual([NOTE]);
    const again = await put('mock-home', seedOf('mock-home', [onWindow('Second')]));
    expect(SeedSyncReport.parse(again.json()).homes[0]?.notes).toEqual({
      created: [],
      updated: [],
      deleted: [],
    });
    expect(await stored()).toMatchObject([{ homeId: 'mock-home', body: 'Second' }]);
  });

  it.each([
    ['a type note', 'a use note', onType, onWindow, 'the catalogue types'],
    ['a use note', 'a type note', onWindow, onType, 'home "mock-home"'],
  ])(
    '%s is not taken by %s with its id, from the same home or another',
    async (_first, _second, first, second, owner) => {
      for (const claimant of ['mock-home', 'other-home']) {
        await ctx.database.db.delete(notes);
        expect((await put('mock-home', seedOf('mock-home', [first('Kept body')]))).statusCode).toBe(
          200,
        );
        const before = await stored();
        const res = await put(claimant, seedOf(claimant, [second('Claimed body')]));
        expect(res.statusCode, `${claimant}: ${res.body}`).toBe(409);
        expect(Conflict.parse(res.json()).message).toContain(`Note "${NOTE}" belongs to ${owner}`);
        expect(res.body).not.toMatch(/Kept body|Claimed body/);
        expect(await stored(), claimant).toEqual(before);
      }
    },
  );

  it.each([
    ['other-home', 'use'],
    ['Not A Home', 'use'],
    [null, 'use'],
    [null, 'type'],
  ])(
    'an unreadable note stored for %s (%s) is not taken by a use note of another home',
    async (homeId, kind) => {
      await ctx.database.db.execute(
        sql`insert into userdata.notes (id, home_id, subject_kind, subject_id, body, created_by, updated_by)
            values (${NOTE}, ${homeId}, ${kind}, ${WINDOW}, 'stored', 'robot', 'robot')`,
      );
      const before = await rawNote();
      const res = await put('mock-home', seedOf('mock-home', [onWindow('Claimed body')]));
      expect(res.statusCode, res.body).toBe(409);
      expect(Conflict.parse(res.json()).conflicts).toEqual([NOTE]);
      expect(res.body).not.toMatch(/stored|Claimed body/);
      expect(await rawNote()).toEqual(before);
    },
  );

  it.each([
    ['a use note in both', onWindow, onWindow],
    ['a type note in one and a use note in the other', onType, onWindow],
    ['a use note in one and a type note in the other', onWindow, onType],
    ['two different type notes', (b: string) => onType(`${b} A`), onType],
  ])('a release with %s fails before the reset and writes nothing', async (_, a, b) => {
    const dir = await twoHomes(
      seedOf('mock-home', [a('Kept body')], [chair]),
      seedOf('other-home', [b('Claimed body')]),
    );
    const before = await homeIds();
    expect(before).toEqual(['home', 'mock-home', 'other-home']);
    const message = await failure(
      runRelease(
        ctx.database,
        {
          resetPublic: true,
          allowDatabaseReset: true,
          homeFiles: undefined,
          purgeHomes: [],
          userdataTrashRetentionDays: 30,
        },
        log,
        dir,
      ),
    );
    expect(message).toContain(`"${NOTE}"`);
    expect(message).not.toMatch(/Kept body|Claimed body/);
    expect(await homeIds()).toEqual(before);
    expect(await ctx.database.db.select().from(notes)).toEqual([]);
    expect(await ctx.database.db.select().from(placements)).toEqual([]);
  });

  it('a release cannot take a note of a home outside it, and applies none of its seeds', async () => {
    const kept = await inject(
      'POST',
      '/api/notes',
      {
        subject: { kind: 'use', id: 'window-souterrain-bath-room-north' },
        homeId: 'home',
        body: 'Kept body',
      },
      agent,
    );
    expect(kept.statusCode, kept.body).toBe(201);
    const { id } = Note.parse(kept.json());
    const before = await stored(id);
    const dir = await twoHomes(
      seedOf('mock-home', [], [chair]),
      seedOf('other-home', [{ ...onWindow('Claimed body'), id }]),
    );
    const message = await failure(release(dir));
    expect(message).toBe(
      `Note "${id}" belongs to home "home": the seed of home "other-home" cannot take it`,
    );
    expect(await stored(id)).toEqual(before);
    expect(await ctx.database.db.select().from(placements)).toEqual([]);
  });

  it('the same type note in two seeds is shared, and a second release changes nothing', async () => {
    const dir = await twoHomes(
      seedOf('mock-home', [onType('Shared body')], [chair]),
      seedOf('other-home', [onType('Shared body')]),
    );
    const report = await release(dir);
    expect(report.seeds.typeNotes.created).toEqual([NOTE]);
    expect(await stored()).toMatchObject([{ homeId: null, body: 'Shared body' }]);
    lines = { info: [], warn: [] };
    const again = await release(dir);
    expect(again.seeds.typeNotes).toEqual({ created: [], updated: [], deleted: [] });
    expect(lines.info).toEqual(
      expect.arrayContaining([
        'release: home "mock-home" seed unchanged',
        'release: home "other-home" seed unchanged',
      ]),
    );
    for (const homeId of ['mock-home', 'other-home']) {
      expect(HomeSeed.parse(JSON.parse(await exported(homeId))).notes).toEqual([
        onType('Shared body'),
      ]);
    }
  });
});
