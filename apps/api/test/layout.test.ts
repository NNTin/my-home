import {
  ApiError,
  HomeId,
  LayoutBaseline,
  LayoutProposal,
  ListPlacementsResponse,
  Placement,
  type LayoutEditInput,
} from '@my-home/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { homeStore } from '../src/db/homes';
import { purgeHome } from '../src/db/purge';
import { resetDatabase } from '../src/db/reset';
import { readHomeFile } from '../src/db/seed';
import { syncHomes } from '../src/db/sync';
import { mockHomeFile } from './fixtures';
import { createTestApp, injector } from './helpers';

const homeId = HomeId.parse('layout-test-home');
const model = { ...(await readHomeFile(mockHomeFile)), id: homeId };
const homeUrl = `/api/homes/${homeId}`;
const url = `${homeUrl}/layout`;
const proposalUrl = (id: string) => `${url}/proposals/${id}`;
function testFeature<T>(items: readonly T[]): T {
  const first = items[0];
  if (!first) throw new Error('Expected a feature in the test home');
  return first;
}
const door = testFeature(model.openings);
const moved = { ...door, offset: { ...door.offset, value: door.offset.value + 0.05 } };
let ctx: Awaited<ReturnType<typeof createTestApp>>;
let request: ReturnType<typeof injector>;

beforeAll(async () => {
  ctx = await createTestApp();
  request = injector(ctx);
});
afterAll(async () => {
  try {
    await purgeHome(ctx.database.db, homeId);
  } finally {
    await ctx.app.close();
  }
});

async function seedBaseline() {
  await purgeHome(ctx.database.db, homeId);
  await homeStore(ctx.database.db).insert(model);
  return LayoutBaseline.parse((await request('GET', url)).json());
}

const inputFor = (baseRevision: string): LayoutEditInput => ({
  baseRevision,
  version: 0,
  levelId: 'souterrain',
  geometry: { openings: [moved] },
  source: { kind: 'manual' },
});
const take = (id: string, version: number, manageLayout = true) =>
  request('POST', `${proposalUrl(id)}/decision`, { action: 'accept', version, manageLayout });

it('stores exact versions, applies only the latest reviewed one, and survives a public reset', async () => {
  const saved = await seedBaseline();
  const input = inputFor(saved.revision);
  const first = LayoutProposal.parse((await request('PUT', proposalUrl('manual'), input)).json());
  expect(first).toMatchObject({ version: 1, status: 'pending', affected: [door.id] });
  expect(first.before.openings[0]).toEqual(door);
  expect(first.after.openings[0]).toEqual(moved);
  expect((await request('PUT', proposalUrl('manual'), input)).json()).toEqual(first);
  const revised = {
    ...input,
    version: 1,
    geometry: {
      ...input.geometry,
      walls: [{ ...testFeature(model.walls), thickness: { value: 0.31, source: 'mock' } }],
    },
  };
  const second = LayoutProposal.parse(
    (await request('PUT', proposalUrl('manual'), revised)).json(),
  );
  expect((await request('GET', `${proposalUrl('manual')}?version=1`)).json()).toEqual(first);
  expect((await take('manual', 1)).statusCode).toBe(409);
  expect((await take('manual', second.version, false)).statusCode).toBe(409);
  expect((await request('GET', homeUrl)).json()).toEqual(saved.model);

  const applied = LayoutProposal.parse((await take('manual', second.version)).json());
  expect(applied).toMatchObject({ status: 'accepted', after: second.after });
  expect((await take('manual', second.version)).json()).toEqual(applied);
  expect((await request('PUT', proposalUrl('old-base'), input)).statusCode).toBe(409);
  await resetDatabase(ctx.database.db);
  await ctx.database.migrate();
  await syncHomes(ctx.database.db, { models: [model] });
  expect((await request('GET', homeUrl)).json()).toEqual(second.after);
  expect((await request('GET', url)).json()).toEqual({
    revision: applied.acceptedRevision,
    managed: true,
    model: second.after,
  });
});

it('rejects invalid batches and requires verified AR alignment and an owner', async () => {
  const saved = await seedBaseline();
  const input = inputFor(saved.revision);
  expect(
    (await request('PUT', proposalUrl('guest'), input, { 'x-my-home-actor': 'agent' })).statusCode,
  ).toBe(403);
  const room = testFeature(model.rooms);
  const invalid = await request('PUT', proposalUrl('invalid'), {
    ...input,
    geometry: {
      rooms: [
        { ...room, outline: [room.outline[0], room.outline[2], room.outline[1], room.outline[3]] },
      ],
      openings: [{ ...door, width: { ...door.width, value: 99 } }],
    },
  });
  expect(invalid.statusCode).toBe(400);
  const paths = ApiError.parse(invalid.json()).issues?.map(({ path }) => path) ?? [];
  expect(paths).toContain(`geometry.rooms.${room.id}.outline`);
  expect(paths.some((path) => path?.includes('openings'))).toBe(true);
  expect((await request('GET', proposalUrl('invalid'))).statusCode).toBe(404);

  const ar = { kind: 'ar', alignment: 'uncertain', evidence: ['Two walks'] };
  expect((await request('PUT', proposalUrl('scan'), { ...input, source: ar })).statusCode).toBe(
    200,
  );
  expect((await take('scan', 1)).statusCode).toBe(422);
  const verified = { ...ar, alignment: 'verified' };
  const review = LayoutProposal.parse(
    (
      await request('PUT', proposalUrl('scan'), {
        ...input,
        version: 1,
        source: verified,
      })
    ).json(),
  );
  expect(review.after.openings[0]).toEqual(moved);
  const rejected = await request('POST', `${proposalUrl('scan')}/decision`, {
    action: 'reject',
    version: 2,
  });
  expect(rejected.json()).toMatchObject({ status: 'rejected' });
  expect((await request('GET', url)).json()).toEqual(saved);
});

it('rolls back geometry and successful placement writes if a later edit conflicts', async () => {
  const saved = await seedBaseline();
  const placementUrl = `${homeUrl}/placements`;
  const chair = { typeId: 'furniture.chair', levelId: 'souterrain', position: { x: -3, z: -2 } };
  const created = Placement.parse((await request('POST', placementUrl, chair)).json());
  const input = {
    ...inputFor(saved.revision),
    placements: [
      { kind: 'create', id: 'draft-chair', body: { ...chair, position: { x: -4, z: -2 } } },
      { kind: 'update', id: created.id, body: { rotationY: 1, version: 1 } },
    ],
  };
  expect((await request('PUT', proposalUrl('mixed'), input)).statusCode).toBe(200);
  expect(
    (await request('PATCH', `${placementUrl}/${created.id}`, { rotationY: 2, version: 1 }))
      .statusCode,
  ).toBe(200);
  expect((await take('mixed', 1)).statusCode).toBe(409);
  expect((await request('GET', url)).json()).toEqual(saved);
  expect(
    ListPlacementsResponse.parse((await request('GET', placementUrl)).json()).items,
  ).toMatchObject([{ id: created.id, rotationY: 2 }]);
  expect((await request('GET', proposalUrl('mixed'))).json()).toMatchObject({ status: 'pending' });
  expect(
    (
      await request('PUT', proposalUrl('mixed'), {
        ...input,
        version: 1,
        placements: [
          input.placements[0],
          { ...input.placements[1], body: { rotationY: 1, version: 2 } },
        ],
      })
    ).statusCode,
  ).toBe(200);
  expect((await take('mixed', 2)).statusCode).toBe(200);
  const placements = ListPlacementsResponse.parse(
    (await request('GET', placementUrl)).json(),
  ).items;
  expect(placements).toHaveLength(2);
  expect(placements).toContainEqual(expect.objectContaining({ id: created.id, rotationY: 1 }));
});

it('keeps a proposal pinned to its base and says so when the saved layout moved on', async () => {
  const saved = await seedBaseline();
  const input = inputFor(saved.revision);
  expect((await request('PUT', proposalUrl('pinned'), input)).statusCode).toBe(200);
  expect((await request('PUT', proposalUrl('ahead'), input)).statusCode).toBe(200);
  const applied = LayoutProposal.parse((await take('ahead', 1)).json());
  const moved = await request('PUT', proposalUrl('pinned'), {
    ...input,
    version: 1,
    baseRevision: applied.acceptedRevision,
  });
  expect(moved.statusCode).toBe(409);
  expect(moved.json()).toMatchObject({ kind: 'conflict', conflicts: ['proposalBase'] });
  const further = { ...door, offset: { ...door.offset, value: door.offset.value + 0.1 } };
  const fresh = await request('PUT', proposalUrl('fresh'), {
    ...input,
    baseRevision: applied.acceptedRevision,
    geometry: { openings: [further] },
  });
  expect(fresh.statusCode).toBe(200);
});
