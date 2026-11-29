import { readFile } from 'node:fs/promises';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runRelease } from '../src/db/release';
import { homes } from '../src/db/schema';
import { history, notes, placements } from '../src/db/userdata-schema';
import { clearUserdata, createTestApp, injector } from './helpers';

const previous = JSON.parse(
  await readFile(
    new URL('../../../packages/shared/test-fixtures/previous-version.json', import.meta.url),
    'utf8',
  ),
) as Record<string, string[]>;

const HOW =
  'The api of the version before validates its responses and fails on a value it does not know, and the release job runs before the new pods. Add the value to the enum in packages/shared in one pull request, and write it (and list it in packages/shared/test-fixtures/previous-version.json) in the next, once the first is deployed.';

describe('what a release writes is readable by the api of the version before', () => {
  let ctx: Awaited<ReturnType<typeof createTestApp>>;
  let inject: ReturnType<typeof injector>;
  beforeAll(async () => {
    ctx = await createTestApp();
    inject = injector(ctx);
    await ctx.database.db.delete(homes);
    await clearUserdata(ctx);
  });
  afterAll(() => ctx.app.close());

  const release = () =>
    runRelease(
      ctx.database,
      {
        resetPublic: false,
        allowDatabaseReset: false,
        homeFiles: undefined,
        purgeHomes: [],
        userdataTrashRetentionDays: 30,
      },
      { info: () => undefined, warn: () => undefined },
    );

  const unknownTo = (known: string[], values: (string | null | undefined)[]) => [
    ...new Set(values.filter((v): v is string => v != null && !known.includes(v))),
  ];
  const unknown = (name: string, values: (string | null | undefined)[]) =>
    unknownTo(previous[name]!, values);

  it('writes only stored values that the version before reads', async () => {
    await release();
    const seeded = await ctx.database.db.select().from(placements);
    expect(seeded.length).toBeGreaterThan(0);
    const changed = await inject(
      'PATCH',
      `/api/homes/${seeded[0]!.homeId}/placements/${seeded[0]!.id}`,
      { version: seeded[0]!.version, name: 'Changed since the seed' },
    );
    expect(changed.statusCode, changed.body).toBe(200);
    const removed = await inject(
      'DELETE',
      `/api/homes/${seeded[1]!.homeId}/placements/${seeded[1]!.id}?version=${seeded[1]!.version}`,
    );
    expect(removed.statusCode, removed.body).toBe(200);
    await release();

    const { db } = ctx.database;
    const entries = await db.select().from(history);
    const placed = await db.select().from(placements);
    const written = await db.select().from(notes);
    const states = entries.flatMap((e) => [e.before, e.after]);
    const found = {
      Actor: unknown('Actor', [
        ...entries.map((e) => e.actor),
        ...written.flatMap((n) => [n.createdBy, n.updatedBy]),
      ]),
      ActorSource: unknown(
        'ActorSource',
        entries.map((e) => e.actorSource),
      ),
      UseKind: unknown(
        'UseKind',
        entries.map((e) => e.useKind),
      ),
      HistoryAction: unknown(
        'HistoryAction',
        entries.map((e) => e.action),
      ),
      SubjectKind: unknown(
        'SubjectKind',
        written.map((n) => n.subjectKind),
      ),
      PlacementMounting: unknown('PlacementMounting', [
        ...placed.map((p) => p.mounting),
        ...states.map((s) => s?.mounting),
      ]),
    };
    expect(found, HOW).toEqual({
      Actor: [],
      ActorSource: [],
      UseKind: [],
      HistoryAction: [],
      SubjectKind: [],
      PlacementMounting: [],
    });
    expect(
      unknownTo(
        ['owner', 'agent'],
        entries.map((e) => e.actor),
      ),
    ).toEqual(['system']);
    const bySeed = entries.filter((e) => e.actor === 'system');
    expect(new Set(bySeed.map((e) => e.action))).toEqual(new Set(['create', 'update', 'restore']));
  });
});
