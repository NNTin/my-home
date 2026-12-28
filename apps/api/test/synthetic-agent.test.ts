import { HomeId } from '@my-home/shared';
import type { ActivitySpot } from '@my-home/shared/activity-spots';
import {
  LIVE_LIFECYCLE,
  LIVE_LIMITS,
  LiveSnapshot,
  privateLeak,
  type LiveMessage,
} from '@my-home/shared/live';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { runRelease } from '../src/db/release';
import { liveFeed } from '../src/live/feed';
import { SYNTHETIC_MOVE_MS, syntheticAgents } from '../src/live/synthetic-agent';
import { createTestApp, injector } from './helpers';
import { manualClock } from './live-clock';

const HOME = HomeId.parse('home');

const spot = (
  id: string,
  activity: ActivitySpot['activity'],
  x: number,
  levelId = 'ground-floor',
): ActivitySpot => ({
  id,
  levelId: levelId as ActivitySpot['levelId'],
  elevation: levelId === 'ground-floor' ? 0 : 2.75,
  roomId: `${levelId}-room` as ActivitySpot['roomId'],
  at: { x, z: -1 },
  yaw: 0.5,
  posture: activity === 'idle' ? 'sit' : 'stand',
  activity,
  capacity: 1,
});
const SPOTS = [
  spot('desk:1', 'code', 1),
  spot('chair:1', 'meet', 2),
  spot('sofa:1', 'idle', 3),
  spot('rack:1', 'monitor', 4, 'first-floor'),
];

function setUp(spots: () => readonly ActivitySpot[] = () => SPOTS, lost = () => false) {
  const clock = manualClock();
  const feed = liveFeed(clock);
  const publish: typeof feed.publish = (...args) =>
    lost()
      ? { outcome: 'expired', accepted: false, seq: -1, expired: true }
      : feed.publish(...args);
  const heard: LiveMessage[] = [];
  feed.watch(HOME, (message) => heard.push(message));
  const failed = vi.fn();
  const agents = syntheticAgents({
    feed: { ...feed, publish },
    clock,
    homes: () => Promise.resolve([HOME]),
    spots: () => Promise.resolve(spots()),
    failed,
  });
  const at = () => feed.snapshot(HOME).map(({ agent, pose }) => ({ ...agent, pose }));
  return { clock, feed, heard, agents, at, failed };
}

describe('the synthetic agent', () => {
  it('shows one agent at an Office desk, coding, with the floor pose of the spot', async () => {
    const { agents, at, feed } = setUp();
    await agents.tick();
    expect(at()).toEqual([
      {
        slot: 1,
        role: 'worker',
        activity: 'code',
        spotId: 'desk:1',
        pose: { position: { x: 1, y: 0, z: -1 }, yaw: 0.5, levelId: 'ground-floor' },
      },
    ]);
    expect(feed.snapshot(HOME)[0]).toMatchObject({ category: 'agent', source: 'synthetic' });
  });

  it('moves every 30 s from the desk to a meeting chair, to the sofa and back', async () => {
    const { agents, at, clock } = setUp();
    agents.start();
    await vi.waitFor(() => expect(at()[0]?.spotId).toBe('desk:1'));
    const visited: (string | undefined)[] = [];
    for (let i = 0; i < 3; i++) {
      clock.advance(SYNTHETIC_MOVE_MS);
      await vi.waitFor(() => expect(at()[0]?.spotId).not.toBe(visited.at(-1) ?? 'desk:1'));
      visited.push(at()[0]?.spotId);
    }
    expect(visited).toEqual(['chair:1', 'sofa:1', 'desk:1']);
    expect(at()).toHaveLength(1);
    agents.stop();
  });

  it('keeps its lease alive between moves, and leaves when stopped', async () => {
    const { agents, at, clock, heard } = setUp();
    agents.start();
    await vi.waitFor(() => expect(at()).toHaveLength(1));
    clock.advance(SYNTHETIC_MOVE_MS - 1);
    expect(at()).toHaveLength(1);
    expect(heard.filter(({ type }) => type === 'gone')).toEqual([]);
    agents.stop();
    expect(at()).toEqual([]);
    expect(heard.at(-1)).toMatchObject({ type: 'gone', reason: 'removed' });
    clock.advance(SYNTHETIC_MOVE_MS * 2);
    expect(at()).toEqual([]);
  });

  it('steps aside while agents from Orchestrator are shown, and comes back when they are gone', async () => {
    const { agents, at, clock, feed, heard } = setUp();
    agents.start();
    await vi.waitFor(() => expect(at()).toHaveLength(1));
    const sources = () => feed.snapshot(HOME).map(({ source }) => source);
    const pose = { position: { x: 3, y: 0, z: -1 }, yaw: 0.5, levelId: 'ground-floor' };
    const publisher = 'agent-publisher';
    const real = feed.lease(HOME, publisher, {
      entities: [
        {
          category: 'agent',
          source: 'agent-activity',
          pose,
          agent: { slot: 1, role: 'orchestrator', activity: 'idle', spotId: 'sofa:1' },
        },
        { category: 'agent', source: 'agent-activity' },
      ],
    });
    clock.advance(LIVE_LIFECYCLE.keepaliveMs);
    expect(sources()).toEqual(['agent-activity']);
    expect(heard.at(-1)).toMatchObject({ type: 'gone', reason: 'removed' });
    const caller = { owner: publisher, secret: real.secret };
    for (let seq = 0; seq < 10; seq++) {
      feed.publish(HOME, real.leaseId, caller, { seq, poses: [] });
      clock.advance(LIVE_LIFECYCLE.keepaliveMs);
    }
    await agents.tick();
    expect(sources()).toEqual(['agent-activity']);
    feed.remove(HOME, real.leaseId, caller);
    await agents.tick();
    expect(sources()).toEqual(['synthetic']);
    agents.stop();
  });

  it('keeps its keepalive going when a re-lease after a lost lease is refused', async () => {
    let lost = false;
    const { agents, at, clock, feed, failed } = setUp(undefined, () => lost);
    agents.start();
    await vi.waitFor(() => expect(at()).toHaveLength(1));
    const person = { category: 'person' as const, source: 'walk' as const };
    const perLease = LIVE_LIMITS.entitiesPerLease;
    for (let held = 1; held < LIVE_LIMITS.entitiesPerHome; held += perLease)
      feed.lease(HOME, 'other', {
        entities: Array.from(
          { length: Math.min(perLease, LIVE_LIMITS.entitiesPerHome - held) },
          () => person,
        ),
      });
    lost = true;
    clock.advance(LIVE_LIFECYCLE.keepaliveMs);
    expect(failed).toHaveBeenCalledTimes(1);
    expect(failed.mock.calls[0]?.[0]).toMatchObject({
      statusCode: 429,
      body: { reason: 'too-many' },
    });
    clock.advance(LIVE_LIFECYCLE.keepaliveMs);
    expect(failed).toHaveBeenCalledTimes(2);
    lost = false;
    clock.advance(LIVE_LIFECYCLE.keepaliveMs);
    expect(failed).toHaveBeenCalledTimes(2);
    expect(at()).toHaveLength(1);
    agents.stop();
  });

  it('skips a tick while the one before it is still running', async () => {
    let asked = 0;
    let answer: (spots: readonly ActivitySpot[]) => void = () => undefined;
    const clock = manualClock();
    const feed = liveFeed(clock);
    const agents = syntheticAgents({
      feed,
      clock,
      homes: () => Promise.resolve([HOME]),
      spots: () => {
        asked += 1;
        return new Promise((resolve) => (answer = resolve));
      },
      failed: vi.fn(),
    });
    const first = agents.tick();
    await vi.waitFor(() => expect(asked).toBe(1));
    await agents.tick();
    expect(asked).toBe(1);
    answer(SPOTS);
    await first;
    expect(feed.snapshot(HOME)).toHaveLength(1);
    const next = agents.tick();
    await vi.waitFor(() => expect(asked).toBe(2));
    answer(SPOTS);
    await next;
    expect(feed.snapshot(HOME)).toHaveLength(1);
  });

  it('leaves a home that has no spot for one of its three activities', async () => {
    let spots = SPOTS;
    const { agents, at } = setUp(() => spots);
    await agents.tick();
    expect(at()).toHaveLength(1);
    spots = SPOTS.filter(({ activity }) => activity !== 'meet');
    await agents.tick();
    expect(at()).toEqual([]);
  });

  it('sends nothing but the slot, the role, the activity and the spot of the agent', async () => {
    const { agents, heard } = setUp();
    await agents.tick();
    const posed = heard.flatMap((message) => (message.type === 'pose' ? [message.entity] : []));
    expect(posed.length).toBeGreaterThan(0);
    for (const message of heard)
      expect(privateLeak(message), JSON.stringify(message)).toBe(undefined);
    for (const entity of posed) {
      expect(Object.keys(entity).sort()).toEqual(
        ['agent', 'category', 'entityId', 'pose', 'source', 'updatedAt'].sort(),
      );
      expect(Object.keys(entity.agent ?? {}).sort()).toEqual([
        'activity',
        'role',
        'slot',
        'spotId',
      ]);
    }
  });
});

describe('AGENT_HQ_LIVE', () => {
  let ctx: Awaited<ReturnType<typeof createTestApp>> | undefined;
  afterEach(async () => {
    await ctx?.app.close();
    ctx = undefined;
  });

  const started = async (env: NodeJS.ProcessEnv) => {
    const clock = manualClock();
    ctx = await createTestApp(env, { liveClock: clock });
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
    clock.advance(SYNTHETIC_MOVE_MS);
    const inject = injector(ctx);
    return async () => LiveSnapshot.parse((await inject('GET', '/api/homes/home/live')).json());
  };

  it('is off by default: the feed has no agent', async () => {
    const live = await started({});
    expect((await live()).entities).toEqual([]);
  });

  it('walks the synthetic agent between the seed home’s desk, meeting chair and sofa', async () => {
    const live = await started({ AGENT_HQ_LIVE: 'true' });
    await vi.waitFor(async () => {
      const [agent] = (await live()).entities;
      expect(agent).toMatchObject({
        category: 'agent',
        source: 'synthetic',
        agent: { slot: 1, role: 'worker', activity: 'code', spotId: 'ground-floor-desk-1:1' },
        pose: { levelId: 'ground-floor', position: { y: 0 } },
      });
    });
  });
});
