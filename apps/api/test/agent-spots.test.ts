import { ListPlacementsResponse, type HomeModel } from '@my-home/shared';
import { AgentSpotsResponse, spotIssues } from '@my-home/shared/activity-spots';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runRelease } from '../src/db/release';
import { homesFolder } from '../src/paths';
import { createTestApp, injector } from './helpers';

const url = '/api/homes/home';

const release = {
  resetPublic: false,
  allowDatabaseReset: false,
  homeFiles: undefined,
  purgeHomes: [],
  userdataTrashRetentionDays: 30,
};
const quiet = { info: () => {}, warn: () => {} };

const designed = (value: number) => ({ value, source: 'designed' as const });
const stairHall = {
  id: 'souterrain-stair-hall-wait',
  levelId: 'souterrain',
  at: { x: designed(1.5), z: designed(-8) },
  yaw: designed(0),
  posture: 'stand',
  activity: 'wait',
} as const;

async function homeWithAgentAt(spot: string, change?: (spots: Record<string, unknown>[]) => void) {
  const dir = await mkdtemp(join(tmpdir(), 'my-home-agent-spots-'));
  const home = JSON.parse(await readFile(join(homesFolder, 'home.json'), 'utf8')) as {
    spots?: unknown[];
    agents?: unknown[];
  };
  home.spots = [...(home.spots ?? []), structuredClone(stairHall)];
  change?.(home.spots as Record<string, unknown>[]);
  home.agents = [
    { id: 'ada', name: 'Ada', spot },
    { id: 'bea', name: 'Bea', spot: stairHall.id },
  ];
  await writeFile(join(dir, 'home.json'), JSON.stringify(home));
  await writeFile(
    join(dir, 'home.seed.json'),
    await readFile(join(homesFolder, 'home.seed.json'), 'utf8'),
  );
  return dir;
}

describe('the agent spots of a home', () => {
  let ctx: Awaited<ReturnType<typeof createTestApp>>;
  let inject: ReturnType<typeof injector>;

  beforeAll(async () => {
    ctx = await createTestApp();
    inject = injector(ctx);
    await runRelease(ctx.database, release, quiet);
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

describe('an agent at a spot that is gone', () => {
  let ctx: Awaited<ReturnType<typeof createTestApp>>;
  let inject: ReturnType<typeof injector>;
  const desk = 'first-floor-desk-1';

  beforeAll(async () => {
    ctx = await createTestApp();
    inject = injector(ctx);
    await runRelease(ctx.database, release, quiet, await homeWithAgentAt(`${desk}:1`));
  });
  afterAll(() => ctx.app.close());

  it('is still answered, and spotIssues names it', async () => {
    const before = await inject('GET', `${url}/agent-spots`);
    expect(before.statusCode, before.body).toBe(200);
    const first = AgentSpotsResponse.parse(before.json());
    expect(first.spots.map((s) => s.id)).toContain(`${desk}:1`);
    expect(first.spots.map((s) => s.id)).not.toContain(stairHall.id);
    const piece = ListPlacementsResponse.parse(
      (await inject('GET', `${url}/placements`)).json(),
    ).items.find((p) => p.id === desk);
    if (!piece) throw new Error(`no ${desk} in the seed`);
    const trashed = await inject('DELETE', `${url}/placements/${desk}?version=${piece.version}`);
    expect(trashed.statusCode, trashed.body).toBe(200);
    const res = await inject('GET', `${url}/agent-spots`);
    expect(res.statusCode, res.body).toBe(200);
    const body = AgentSpotsResponse.parse(res.json());
    expect(body.agents.map((a) => a.id)).toEqual(['ada', 'bea']);
    const model = (await inject('GET', url)).json<HomeModel>();
    const placed = ListPlacementsResponse.parse(
      (await inject('GET', `${url}/placements`)).json(),
    ).items;
    expect(spotIssues(model, placed, body)).toEqual([
      { spotId: `${desk}:1`, message: 'Agent "ada" stands at no spot' },
      { spotId: stairHall.id, message: 'Agent "bea" stands at no spot' },
    ]);
  });
});

describe('a home file with a spot that is gone', () => {
  it('is refused at release: an explicit spot in no room, and an agent at a spot the home has not', async () => {
    const ctx = await createTestApp();
    try {
      const outside = await homeWithAgentAt('no-such-spot', (spots) => {
        const last = spots.at(-1);
        if (last) last.at = { x: designed(100), z: designed(100) };
      });
      await expect(runRelease(ctx.database, release, quiet, outside)).rejects.toThrow(
        /spot souterrain-stair-hall-wait: In no room of its level\n- spot no-such-spot: Agent "ada" stands at no spot/,
      );
    } finally {
      await ctx.app.close();
    }
  });
});
