import {
  ApiError,
  HomeId,
  HomeModel,
  LevelId,
  ListPlacementsResponse,
  Placement,
  WallId,
} from '@my-home/shared';
import {
  LayoutBaseline,
  LayoutProposal,
  LayoutProposalList,
  type LayoutEditInput,
} from '@my-home/shared/layout';
import { and, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { homeStore } from '../src/db/homes';
import { layoutProposals } from '../src/db/layout-schema';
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
const shifted = (by: number) => Math.round((door.offset.value + by) * 1000) / 1000;
const moved = { ...door, offset: { value: shifted(0.05), source: 'measured' as const } };
let ctx: Awaited<ReturnType<typeof createTestApp>>;
let request: ReturnType<typeof injector>;

beforeAll(async () => {
  ctx = await createTestApp({}, { gitHome: async (id) => (id === homeId ? model : undefined) });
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
  levelId: LevelId.parse('souterrain'),
  operations: [{ kind: 'setOpening', openingId: door.id, offset: shifted(0.05) }],
  source: { kind: 'manual' },
});
function acceptedProposal(body: unknown) {
  const proposal = LayoutProposal.parse(body);
  if (proposal.status !== 'accepted')
    throw new Error(`Expected an accepted proposal: ${proposal.status}`);
  return proposal;
}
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
    operations: [
      ...input.operations,
      {
        kind: 'setWallThickness',
        wallId: WallId.parse('souterrain-wall-hall-west'),
        thickness: 0.15,
      },
    ],
  };
  const second = LayoutProposal.parse(
    (await request('PUT', proposalUrl('manual'), revised)).json(),
  );
  expect((await request('GET', `${proposalUrl('manual')}?version=1`)).json()).toEqual(first);
  expect((await take('manual', 1)).statusCode).toBe(409);
  expect((await take('manual', second.version, false)).statusCode).toBe(409);
  expect((await request('GET', homeUrl)).json()).toEqual(saved.model);

  const applied = acceptedProposal((await take('manual', second.version)).json());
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
  const invalid = await request('PUT', proposalUrl('invalid'), {
    ...input,
    operations: [
      { kind: 'moveWall', wallId: WallId.parse('souterrain-wall-hall-west'), by: -2.2 },
      { kind: 'setOpening', openingId: door.id, offset: 9.9 },
    ],
  });
  expect(invalid.statusCode).toBe(400);
  const issues = ApiError.parse(invalid.json()).issues ?? [];
  expect(issues.map(({ path }) => path)).toContain('rooms.souterrain-hallway.outline');
  expect(issues.some(({ message }) => message.startsWith('Operation 2: '))).toBe(true);
  const exterior = await request('PUT', proposalUrl('invalid'), {
    ...input,
    operations: [{ kind: 'moveWall', wallId: WallId.parse('souterrain-wall-back'), by: 0.1 }],
  });
  expect(ApiError.parse(exterior.json()).issues?.[0]?.message).toContain('exterior');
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
  expect(review.operations).toEqual(input.operations);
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
  const chair = {
    typeId: 'furniture.chair',
    levelId: LevelId.parse('souterrain'),
    position: { x: -3, z: -2 },
  };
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

it('saves a reviewed parameter change of a piece, and refuses one its type does not allow', async () => {
  const saved = await seedBaseline();
  const placementUrl = `${homeUrl}/placements`;
  const bed = Placement.parse(
    (
      await request('POST', placementUrl, {
        typeId: 'furniture.bed',
        levelId: LevelId.parse('souterrain'),
        position: { x: -3, z: -2 },
      })
    ).json(),
  );
  const proposal = (id: string, params: Record<string, string | number>) =>
    request('PUT', proposalUrl(id), {
      baseRevision: saved.revision,
      version: 0,
      operations: [],
      source: { kind: 'manual' },
      placements: [{ kind: 'update', id: bed.id, body: { version: 1, params } }],
    });
  expect((await proposal('not-for-a-bed', { sashes: 2 })).statusCode).toBe(200);
  const refused = await take('not-for-a-bed', 1, false);
  expect(refused.statusCode).toBe(400);
  expect(ApiError.parse(refused.json()).message).toMatch(
    /Invalid params: params: Unrecognized key/,
  );
  const unchanged = ListPlacementsResponse.parse((await request('GET', placementUrl)).json());
  expect(unchanged.items).toMatchObject([{ id: bed.id, params: {}, version: 1 }]);
  expect((await proposal('bed-colour', { color: '#112233' })).statusCode).toBe(200);
  expect((await take('bed-colour', 1, false)).statusCode).toBe(200);
  const after = ListPlacementsResponse.parse((await request('GET', placementUrl)).json());
  expect(after.items).toMatchObject([{ id: bed.id, params: { color: '#112233' }, version: 2 }]);
});

it('keeps a proposal pinned to its base and says so when the saved layout moved on', async () => {
  const saved = await seedBaseline();
  const input = inputFor(saved.revision);
  expect((await request('PUT', proposalUrl('pinned'), input)).statusCode).toBe(200);
  expect((await request('PUT', proposalUrl('ahead'), input)).statusCode).toBe(200);
  const applied = acceptedProposal((await take('ahead', 1)).json());
  const moved = await request('PUT', proposalUrl('pinned'), {
    ...input,
    version: 1,
    baseRevision: applied.acceptedRevision,
  });
  expect(moved.statusCode).toBe(409);
  expect(moved.json()).toMatchObject({ kind: 'conflict', conflicts: ['proposalBase'] });
  const fresh = await request('PUT', proposalUrl('fresh'), {
    ...input,
    baseRevision: applied.acceptedRevision,
    operations: [{ kind: 'setOpening', openingId: door.id, offset: shifted(0.1) }],
  });
  expect(fresh.statusCode).toBe(200);
});

it('reports furniture that a wall move leaves misplaced', async () => {
  const saved = await seedBaseline();
  const placementUrl = `${homeUrl}/placements`;
  const chair = {
    typeId: 'furniture.chair',
    levelId: LevelId.parse('souterrain'),
    position: { x: 0, z: -2 },
  };
  const created = Placement.parse((await request('POST', placementUrl, chair)).json());
  const proposal = LayoutProposal.parse(
    (
      await request('PUT', proposalUrl('furniture'), {
        ...inputFor(saved.revision),
        operations: [
          { kind: 'moveWall', wallId: WallId.parse('souterrain-wall-hall-west'), by: -0.3 },
        ],
      })
    ).json(),
  );
  expect(proposal.consequences).toContainEqual(
    expect.objectContaining({ feature: 'placement', id: created.id, effect: 'check' }),
  );
  expect(proposal.consequences).toContainEqual(
    expect.objectContaining({ feature: 'wall', id: 'souterrain-wall-living-bedroom' }),
  );
});

const withoutOperations = (stored: Record<string, unknown>) =>
  Object.fromEntries(
    Object.entries(stored).filter(([key]) => key !== 'operations' && key !== 'consequences'),
  );
const storeLegacy = async (id: string, snapshot: (stored: Record<string, unknown>) => unknown) => {
  const [row] = await ctx.database.db
    .select()
    .from(layoutProposals)
    .where(and(eq(layoutProposals.homeId, homeId), eq(layoutProposals.id, id)));
  if (!row) throw new Error(`no proposal ${id}`);
  await ctx.database.db
    .update(layoutProposals)
    .set({
      snapshot: sql`${JSON.stringify(snapshot({ ...row.snapshot }))}::jsonb`,
      status: null,
      outcome: null,
    })
    .where(and(eq(layoutProposals.homeId, homeId), eq(layoutProposals.id, id)));
};

it('reads a proposal stored before operations as rejected, and one stored with its status as it was', async () => {
  const saved = await seedBaseline();
  for (const id of ['legacy', 'legacy-accepted', 'legacy-pending', 'legacy-rejected'])
    expect((await request('PUT', proposalUrl(id), inputFor(saved.revision))).statusCode).toBe(200);
  await storeLegacy('legacy', (stored) => ({ ...withoutOperations(stored), status: 'pending' }));
  await storeLegacy('legacy-accepted', (stored) => ({
    ...withoutOperations(stored),
    status: 'accepted',
    acceptedRevision: 'r-1',
  }));
  await storeLegacy('legacy-pending', (stored) => ({ ...stored, status: 'pending' }));
  await storeLegacy('legacy-rejected', (stored) => ({ ...stored, status: 'rejected' }));
  expect((await request('GET', proposalUrl('legacy'))).json()).toMatchObject({
    status: 'rejected',
    reason: 'owner',
    operations: [],
  });
  expect((await request('GET', proposalUrl('legacy-accepted'))).json()).toMatchObject({
    status: 'accepted',
    acceptedRevision: 'r-1',
    createdPlacements: {},
  });
  expect((await take('legacy', 1)).statusCode).toBe(409);
  const listed = LayoutProposalList.parse((await request('GET', `${url}/proposals`)).json());
  expect(listed.items).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ id: 'legacy', status: 'rejected', changes: 0 }),
      expect.objectContaining({ id: 'legacy-accepted', status: 'accepted', changes: 0 }),
      expect.objectContaining({ id: 'legacy-pending', status: 'pending', changes: 1 }),
      expect.objectContaining({ id: 'legacy-rejected', status: 'rejected', changes: 1 }),
    ]),
  );
  const waiting = await request('GET', `${url}/proposals?status=pending`);
  expect(LayoutProposalList.parse(waiting.json()).items.map(({ id }) => id)).toEqual([
    'legacy-pending',
  ]);
  const rejected = await request('POST', `${proposalUrl('legacy-pending')}/decision`, {
    action: 'reject',
    version: 1,
  });
  expect(rejected.json()).toMatchObject({ status: 'rejected', reason: 'owner' });
  const [row] = await ctx.database.db
    .select()
    .from(layoutProposals)
    .where(and(eq(layoutProposals.homeId, homeId), eq(layoutProposals.id, 'legacy-pending')));
  expect(row).toMatchObject({
    status: 'rejected',
    outcome: { status: 'rejected', reason: 'owner' },
  });
  expect(row?.snapshot).toMatchObject({ status: 'pending' });
});

it('lists the latest version of each pending AR proposal for the saved layout', async () => {
  const saved = await seedBaseline();
  const ar: LayoutEditInput = {
    ...inputFor(saved.revision),
    source: { kind: 'ar', alignment: 'verified', evidence: ['2 walks, 3 usable passes'] },
  };
  expect((await request('PUT', proposalUrl('ar-souterrain-1'), ar)).statusCode).toBe(200);
  const next = {
    ...ar,
    version: 1,
    operations: [{ kind: 'setOpening' as const, openingId: door.id, offset: shifted(0.06) }],
  };
  expect((await request('PUT', proposalUrl('ar-souterrain-1'), next)).statusCode).toBe(200);
  expect((await request('PUT', proposalUrl('by-hand'), inputFor(saved.revision))).statusCode).toBe(
    200,
  );
  const listed = LayoutProposalList.parse(
    (await request('GET', `${url}/proposals?source=ar&status=pending`)).json(),
  );
  expect(listed.items).toEqual([
    expect.objectContaining({ id: 'ar-souterrain-1', version: 2, changes: 1, status: 'pending' }),
  ]);
  const all = LayoutProposalList.parse((await request('GET', `${url}/proposals`)).json());
  expect(all.items.map(({ id }) => id).sort()).toEqual(['ar-souterrain-1', 'by-hand']);
});

it('returns a managed home to its layout in git and rejects the proposals still waiting', async () => {
  const saved = await seedBaseline();
  expect((await request('PUT', proposalUrl('kept'), inputFor(saved.revision))).statusCode).toBe(
    200,
  );
  expect((await take('kept', 1)).statusCode).toBe(200);
  const managed = LayoutBaseline.parse((await request('GET', url)).json());
  expect(managed.managed).toBe(true);
  const waiting = {
    ...inputFor(managed.revision),
    operations: [{ kind: 'setOpening' as const, openingId: door.id, offset: shifted(0.1) }],
  };
  expect((await request('PUT', proposalUrl('waiting'), waiting)).statusCode).toBe(200);
  const again = {
    ...waiting,
    version: 1,
    operations: [{ kind: 'setOpening' as const, openingId: door.id, offset: shifted(0.2) }],
  };
  expect((await request('PUT', proposalUrl('waiting'), again)).statusCode).toBe(200);
  expect((await request('DELETE', url, undefined, { 'x-my-home-actor': 'agent' })).statusCode).toBe(
    403,
  );

  const back = await request('DELETE', url);
  expect(back.statusCode).toBe(200);
  const baseline = LayoutBaseline.parse(back.json());
  expect(baseline.managed).toBe(false);
  expect(baseline.model.openings.find(({ id }) => id === door.id)?.offset.value).toBe(
    door.offset.value,
  );
  const home = HomeModel.parse((await request('GET', homeUrl)).json());
  expect(home.openings.find(({ id }) => id === door.id)?.offset.value).toBe(door.offset.value);
  expect(LayoutBaseline.parse((await request('GET', url)).json())).toEqual(baseline);
  expect((await request('GET', proposalUrl('waiting'))).json()).toMatchObject({
    version: 2,
    status: 'rejected',
    reason: 'returned-to-git',
  });
  expect((await request('GET', `${proposalUrl('waiting')}?version=1`)).json()).toMatchObject({
    status: 'pending',
  });
  expect(LayoutProposal.parse((await request('GET', proposalUrl('kept'))).json()).status).toBe(
    'accepted',
  );
});

it('serves, counts and commits exactly the stored furniture edits of a proposal', async () => {
  const saved = await seedBaseline();
  const placementUrl = `${homeUrl}/placements`;
  const chairAt = (x: number, z: number) => ({
    typeId: 'furniture.chair',
    levelId: LevelId.parse('souterrain'),
    position: { x, z },
  });
  const furniture = async () =>
    ListPlacementsResponse.parse((await request('GET', placementUrl)).json())
      .items.map(({ id, position }) => ({ id, position }))
      .sort((a, b) => a.id.localeCompare(b.id));
  const moved = Placement.parse((await request('POST', placementUrl, chairAt(-3, -2))).json());
  const removed = Placement.parse((await request('POST', placementUrl, chairAt(-4, -2))).json());
  const placements = [
    { kind: 'create', id: 'draft-stool', body: chairAt(-3.5, -1.2) },
    { kind: 'update', id: moved.id, body: { version: 1, position: { x: -3, z: -1.8 } } },
    { kind: 'remove', id: removed.id, version: 1 },
  ];
  const input = { ...inputFor(saved.revision), operations: [], placements };
  for (const id of ['stored-furniture', 'unwanted-furniture'])
    expect((await request('PUT', proposalUrl(id), input)).statusCode).toBe(200);
  await storeLegacy('stored-furniture', (stored) => ({ ...stored, status: 'pending' }));

  const review = LayoutProposal.parse(
    (await request('GET', proposalUrl('stored-furniture'))).json(),
  );
  expect(review).toMatchObject({ status: 'pending', operations: [], placements });
  const waiting = LayoutProposalList.parse(
    (await request('GET', `${url}/proposals?status=pending`)).json(),
  );
  expect(waiting.items).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ id: 'stored-furniture', changes: 3 }),
      expect.objectContaining({ id: 'unwanted-furniture', changes: 3 }),
    ]),
  );

  const untouched = await furniture();
  const rejected = await request('POST', `${proposalUrl('unwanted-furniture')}/decision`, {
    action: 'reject',
    version: 1,
  });
  expect(rejected.json()).toMatchObject({ status: 'rejected', placements });
  expect(await furniture()).toEqual(untouched);

  const accepted = acceptedProposal((await take('stored-furniture', 1, false)).json());
  expect(accepted.placements).toEqual(review.placements);
  const stool = accepted.createdPlacements['draft-stool'];
  expect(await furniture()).toEqual(
    [
      { id: moved.id, position: { x: -3, z: -1.8 } },
      { id: stool, position: { x: -3.5, z: -1.2 } },
    ].sort((a, b) => String(a.id).localeCompare(String(b.id))),
  );
  expect((await request('GET', url)).json()).toEqual(saved);
});
