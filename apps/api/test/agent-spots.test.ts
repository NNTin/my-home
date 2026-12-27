import { ListPlacementsResponse, type HomeModel } from '@my-home/shared';
import { AgentSpotsResponse, spotIssues } from '@my-home/shared/activity-spots';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runRelease } from '../src/db/release';
import { createTestApp, injector } from './helpers';

const url = '/api/homes/home';

describe('the agent spots of a home', () => {
  let ctx: Awaited<ReturnType<typeof createTestApp>>;
  let inject: ReturnType<typeof injector>;

  beforeAll(async () => {
    ctx = await createTestApp();
    inject = injector(ctx);
    await runRelease(
      ctx.database,
      {
        resetPublic: false,
        allowDatabaseReset: false,
        homeFiles: undefined,
        purgeHomes: [],
        userdataTrashRetentionDays: 30,
      },
      { info: () => {}, warn: () => {} },
    );
  });
  afterAll(() => ctx.app.close());

  const spots = async () => {
    const res = await inject('GET', `${url}/agent-spots`);
    expect(res.statusCode, res.body).toBe(200);
    return AgentSpotsResponse.parse(res.json());
  };
  const placed = async () =>
    ListPlacementsResponse.parse((await inject('GET', `${url}/placements`)).json()).items;

  it('derives them from the placed pieces and the home, valid and free of issues', async () => {
    const body = await spots();
    const model = (await inject('GET', url)).json<HomeModel>();
    expect(spotIssues(model, await placed(), body)).toEqual([]);
    expect(body.spots.map((s) => s.id)).toEqual(
      expect.arrayContaining(['first-floor-stair-arrival', 'first-floor-hallway-wait']),
    );
    expect(new Set(body.spots.map((s) => s.levelId))).toEqual(
      new Set(['ground-floor', 'first-floor']),
    );
  });

  it('moves a derived spot when its piece moves', async () => {
    const desk = (await placed()).find(
      (p) => p.typeId === 'furniture.desk' && p.levelId === 'ground-floor',
    );
    if (!desk) throw new Error('no desk on the ground floor');
    const before = (await spots()).spots.find((s) => s.placementId === desk.id);
    const res = await inject('PATCH', `${url}/placements/${desk.id}`, {
      version: desk.version,
      position: { x: desk.position.x + 0.1, z: desk.position.z },
    });
    expect(res.statusCode, res.body).toBe(200);
    const after = (await spots()).spots.find((s) => s.placementId === desk.id);
    expect(after?.at.x).toBeCloseTo((before?.at.x ?? 0) + 0.1);
  });

  it('answers 404 for a home that is not there', async () => {
    expect((await inject('GET', '/api/homes/no-such-home/agent-spots')).statusCode).toBe(404);
  });
});
