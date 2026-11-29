import { HomeModel, HomeSeed, SeedSyncReport, seedIssues } from '@my-home/shared';
import { asc } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { homes } from '../src/db/schema';
import { readHomeFile, seedHomes } from '../src/db/seed';
import { seedChangeCount } from '../src/db/seed-sync';
import {
  history,
  homeSettings,
  issuedIds,
  notes,
  openingOverrides,
  placements,
} from '../src/db/userdata-schema';
import { mockHomeFile, testSeedFiles } from './fixtures';
import { clearUserdata, createTestApp, injector } from './helpers';

const mockHome = await readHomeFile(mockHomeFile);
const agent = { 'x-my-home-actor': 'agent' };
const home = '/api/homes/mock-home';

describe('an export and its import are inverse', () => {
  let ctx: Awaited<ReturnType<typeof createTestApp>>;
  let inject: ReturnType<typeof injector>;
  beforeAll(async () => {
    ctx = await createTestApp();
    inject = injector(ctx);
  });
  beforeEach(async () => {
    await ctx.database.db.delete(homes);
    await clearUserdata(ctx);
    await seedHomes(ctx.database.db, { files: testSeedFiles });
  });
  afterAll(() => ctx.app.close());

  const ok = async (
    method: 'POST' | 'PUT' | 'PATCH' | 'DELETE',
    url: string,
    body?: unknown,
    status = 200,
  ) => {
    const res = await inject(method, url, body, agent);
    expect(res.statusCode, `${method} ${url}: ${res.body}`).toBe(status);
    return res;
  };

  const stored = async () => {
    const { db } = ctx.database;
    return {
      placements: await db.select().from(placements).orderBy(asc(placements.id)),
      overrides: await db.select().from(openingOverrides).orderBy(asc(openingOverrides.useId)),
      notes: await db.select().from(notes).orderBy(asc(notes.id)),
      history: await db.select().from(history).orderBy(asc(history.seq)),
      issuedIds: await db.select().from(issuedIds).orderBy(asc(issuedIds.id)),
      settings: await db.select().from(homeSettings),
      homes: await db.select().from(homes).orderBy(asc(homes.id)),
    };
  };

  const seedRoundTrip = async (step: string) => {
    const before = await stored();
    const exported = await inject('GET', `${home}/seed`);
    expect(exported.statusCode, step).toBe(200);
    const seed = HomeSeed.parse(JSON.parse(exported.body));
    expect(seedIssues(seed, mockHome), step).toEqual([]);

    const imported = await inject('PUT', `${home}/seed`, seed, agent);
    expect(imported.statusCode, `${step}: ${imported.body}`).toBe(200);
    const report = SeedSyncReport.parse(imported.json());
    expect(
      report.homes.map((changes) => seedChangeCount(changes)),
      step,
    ).toEqual([0]);
    expect(seedChangeCount(report.typeNotes), step).toBe(0);

    expect(await stored(), step).toEqual(before);
    expect((await inject('GET', `${home}/seed`)).body, step).toBe(exported.body);
  };

  it('the seed: import(export(db)) is accepted and changes nothing, after every kind of write', async () => {
    await seedRoundTrip('an empty home');

    const bed = (
      await ok(
        'POST',
        `${home}/placements`,
        {
          typeId: 'furniture.bed',
          levelId: 'souterrain',
          position: { x: -3, z: 2.5 },
          rotationY: 0.3,
          params: { width: 1.8, color: '#AABBCC' },
        },
        201,
      )
    ).json();
    const lamp = (
      await ok(
        'POST',
        `${home}/placements`,
        {
          typeId: 'fixture.downlight',
          levelId: 'souterrain',
          position: { x: 3, z: -2 },
          rotationY: 0,
        },
        201,
      )
    ).json();
    await seedRoundTrip('two placements');

    await ok('PUT', `${home}/opening-overrides/souterrain-kitchen-window`, {
      version: 0,
      params: { frameColor: '#383E42', sashes: 2 },
    });
    await seedRoundTrip('an opening override');

    const onBed = (
      await ok(
        'POST',
        '/api/notes',
        { subject: { kind: 'use', id: bed.id }, homeId: 'mock-home', body: 'Guest bed' },
        201,
      )
    ).json();
    const onLamp = (
      await ok(
        'POST',
        '/api/notes',
        { subject: { kind: 'use', id: lamp.id }, homeId: 'mock-home', body: 'Too bright' },
        201,
      )
    ).json();
    await ok(
      'POST',
      '/api/notes',
      {
        subject: { kind: 'use', id: 'souterrain-kitchen-window' },
        homeId: 'mock-home',
        body: 'Sticks in winter',
      },
      201,
    );
    await ok(
      'POST',
      '/api/notes',
      { subject: { kind: 'type', id: 'furniture.bed' }, body: 'Slats squeak' },
      201,
    );
    await seedRoundTrip('notes on a placement, an opening and a type');

    await ok('PATCH', `${home}/placements/${bed.id}`, {
      version: 1,
      name: 'Guest bed',
      params: { width: 1.6 },
    });
    await ok('PATCH', `/api/notes/${onBed.id}`, { body: 'Guest bed, 160 cm' });
    await seedRoundTrip('a changed placement and a changed note');

    await ok('DELETE', `${home}/placements/${lamp.id}?version=1`);
    await seedRoundTrip('a placement in the trash that has a note');

    const noteOfTrashed = (await stored()).notes.find((n) => n.id === onLamp.id);
    expect(noteOfTrashed?.deletedAt).toBeNull();

    await ok('PUT', `${home}/opening-overrides/souterrain-kitchen-window`, {
      version: 1,
      params: {},
    });
    await seedRoundTrip('an override that was cleared');

    await ok('DELETE', `/api/notes/${onBed.id}`, undefined, 204);
    await seedRoundTrip('a deleted note');

    const [latest] = (await inject('GET', `${home}/uses/${bed.id}/history`)).json().items;
    await ok('POST', `${home}/uses/${bed.id}/history/${latest.id}/undo`);
    await seedRoundTrip('an undo');

    await ok('POST', `${home}/placements/${lamp.id}/restore`);
    await seedRoundTrip('a placement back from the trash, with its note');

    await ok('PUT', `${home}/settings`, {
      version: 0,
      magneticDeclination: { value: 4.2, source: 'measured' },
    });
    await seedRoundTrip('home settings');
  });

  it('the home: import(export(db)) is accepted and the home reads the same', async () => {
    const check = async (step: string) => {
      const before = await stored();
      const exported = await inject('GET', `${home}/export`);
      expect(exported.statusCode, step).toBe(200);
      const model = HomeModel.parse(JSON.parse(exported.body));

      const imported = await inject('POST', '/api/homes/import', model, agent);
      expect(imported.statusCode, `${step}: ${imported.body}`).toBe(200);
      expect(imported.json(), step).toEqual(model);

      expect((await inject('GET', `${home}/export`)).body, step).toBe(exported.body);
      expect((await inject('GET', home)).json(), step).toEqual(model);
      const after = await stored();
      expect({ ...after, homes: [] }, step).toEqual({ ...before, homes: [] });
      expect(
        after.homes.map((h) => h.id),
        step,
      ).toEqual(before.homes.map((h) => h.id));
      return { before, after };
    };

    const plain = await check('the home as git has it');
    expect(plain.after.homes.map((h) => h.model)).toEqual(plain.before.homes.map((h) => h.model));

    await ok(
      'POST',
      `${home}/placements`,
      { typeId: 'furniture.bed', levelId: 'souterrain', position: { x: -3, z: 2.5 } },
      201,
    );
    await ok('PUT', `${home}/settings`, {
      version: 0,
      magneticDeclination: { value: 4.2, source: 'measured' },
    });
    await check('a home with a placement and a declination of its own');
  });
});
