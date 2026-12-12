import { ListHistoryResponse, Placement, UseConflict } from '@my-home/shared';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { UNREADABLE_CHANGE } from '../src/db/history';
import { rowsOf } from '../src/db/rows';
import { seedHomes } from '../src/db/seed';
import { testSeedFiles } from './fixtures';
import { clearUserdata, createTestApp, injector } from './helpers';

const home = '/api/homes/mock-home';
const FUTURE_KIND = '5c6f0a52-6a0f-4a57-9d55-0f3a5a1d2e31';
const FUTURE_ACTION = '5c6f0a52-6a0f-4a57-9d55-0f3a5a1d2e32';

describe('a history entry a newer version wrote', () => {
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

  const historyOf = async (useId: string) =>
    ListHistoryResponse.parse((await inject('GET', `${home}/uses/${useId}/history`)).json()).items;
  const counts = async () =>
    rowsOf(
      ctx.database.db,
      sql`select (select count(*)::int from userdata.history) as history,
                 (select max(version)::int from userdata.placements) as version`,
      z.object({ history: z.number(), version: z.number().nullable() }),
    );

  it('is listed as unreadable, cannot be undone, and an undo of it writes nothing', async () => {
    const bed = Placement.parse(
      (
        await inject('POST', `${home}/placements`, {
          typeId: 'furniture.bed',
          levelId: 'souterrain',
          position: { x: -3, z: 2.5 },
        })
      ).json(),
    );
    await ctx.database.db.execute(
      sql`insert into userdata.history (id, home_id, use_id, use_kind, action, actor, actor_source, before, after)
          values (${FUTURE_KIND}, 'mock-home', ${bed.id}, 'future', 'update', 'owner', 'default', null, '{"params":{}}'::jsonb),
                 (${FUTURE_ACTION}, 'mock-home', ${bed.id}, 'placement', 'teleport', 'owner', 'default', null, null)`,
    );
    const entries = await historyOf(bed.id);
    const unreadable = entries.filter((e) => 'unreadable' in e);
    expect(unreadable.map((e) => [e.id, e.useKind, e.action, e.canUndo])).toEqual([
      [FUTURE_ACTION, 'placement', 'teleport', false],
      [FUTURE_KIND, 'future', 'update', false],
    ]);
    expect(unreadable[0]?.changes).toEqual([{ field: 'unreadable', text: UNREADABLE_CHANGE }]);
    expect(entries.filter((e) => !('unreadable' in e)).map((e) => e.action)).toEqual(['create']);

    const before = await counts();
    for (const id of [FUTURE_KIND, FUTURE_ACTION]) {
      const answer = await inject('POST', `${home}/uses/${bed.id}/history/${id}/undo`);
      expect(answer.statusCode, answer.body).toBe(409);
      expect(UseConflict.parse(answer.json()).conflicts).toEqual(['unreadable']);
    }
    expect(await counts()).toEqual(before);
  });
});
