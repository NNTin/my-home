import {
  LIVE_LIFECYCLE,
  LIVE_LIMITS,
  type LiveMessage,
  type LivePublish,
} from '@my-home/shared/live';
import { describe, expect, it } from 'vitest';
import { HttpProblem } from '../src/core/errors';
import { liveFeed } from '../src/live/feed';
import { manualClock } from './live-clock';

const pose = (x: number) => ({ position: { x, y: 0, z: 0 }, yaw: 0 });
const person = { category: 'person' as const, source: 'walk' as const };
const walker = { entities: [person] };

function setUp() {
  const clock = manualClock();
  const feed = liveFeed(clock);
  const heard: LiveMessage[] = [];
  const lease = (homeId = 'home-a', owner = 'alice') => {
    const made = feed.lease(homeId, owner, walker);
    const caller = { owner, secret: made.secret };
    const [entityId = ''] = made.entityIds;
    const publish = (seq: number, x?: number) =>
      feed.publish(homeId, made.leaseId, caller, {
        seq,
        poses: x === undefined ? [] : [{ entityId, pose: pose(x) }],
      });
    return { made, caller, entityId, publish };
  };
  return {
    clock,
    feed,
    heard,
    lease,
    watch: (homeId = 'home-a') => feed.watch(homeId, (m) => heard.push(m)),
  };
}

const refusal = (run: () => unknown) => {
  try {
    run();
  } catch (error) {
    if (error instanceof HttpProblem) return { status: error.statusCode, body: error.body };
    throw error;
  }
  throw new Error('expected a refusal');
};

describe('the live feed', () => {
  it('shows an entity whose lease came with its pose at once, without a write', () => {
    const { feed, heard, watch } = setUp();
    watch();
    const made = feed.lease('home-a', 'alice', {
      entities: [{ ...person, pose: pose(3), quality: { state: 'tracking' } }],
    });
    const shown = {
      entityId: made.entityIds[0],
      category: 'person',
      source: 'walk',
      pose: pose(3),
      quality: { state: 'tracking' },
      updatedAt: new Date(0).toISOString(),
    };
    expect(heard.at(-1)).toEqual({ type: 'pose', entity: shown });
    expect(feed.snapshot('home-a')).toEqual([shown]);
    const quiet = feed.lease('home-a', 'bob', walker);
    expect(heard).toHaveLength(2);
    expect(feed.snapshot('home-a').map(({ entityId }) => entityId)).not.toContain(
      quiet.entityIds[0],
    );
  });

  it('gives a late viewer the snapshot of the latest poses', () => {
    const { feed, heard, lease, watch } = setUp();
    const { entityId, publish } = lease();
    publish(0, 1);
    publish(1, 2);
    watch();
    expect(heard).toEqual([
      {
        type: 'snapshot',
        entities: [
          {
            entityId,
            category: 'person',
            source: 'walk',
            pose: pose(2),
            updatedAt: new Date(0).toISOString(),
          },
        ],
      },
    ]);
    expect(feed.snapshot('home-a')).toHaveLength(1);
  });

  it('tells a viewer nothing more once it has stopped watching', () => {
    const { heard, lease, watch } = setUp();
    const stop = watch();
    const { publish } = lease();
    publish(0, 1);
    stop();
    publish(1, 2);
    expect(heard.map((m) => m.type)).toEqual(['snapshot', 'pose']);
  });

  it('shows an entity only once it has a pose', () => {
    const { feed, heard, lease, watch } = setUp();
    watch();
    lease();
    expect(feed.snapshot('home-a')).toEqual([]);
    expect(heard).toEqual([{ type: 'snapshot', entities: [] }]);
  });

  it('expires a lease after the last accepted write, keepalives included', () => {
    const { clock, feed, heard, lease, watch } = setUp();
    watch();
    const { entityId, publish } = lease();
    publish(0, 1);
    clock.advance(LIVE_LIFECYCLE.expiryMs - 1);
    publish(1);
    clock.advance(LIVE_LIFECYCLE.expiryMs - 1);
    expect(feed.snapshot('home-a')).toHaveLength(1);
    clock.advance(1);
    expect(feed.snapshot('home-a')).toEqual([]);
    expect(heard.at(-1)).toEqual({ type: 'gone', entityId, reason: 'expired' });
    expect(publish(2, 3)).toEqual({ accepted: false, seq: -1, expired: true });
  });

  it('discards out-of-order sequence numbers without renewing the lease', () => {
    const { clock, feed, lease } = setUp();
    const { publish } = lease();
    expect(publish(5, 5)).toEqual({ accepted: true, seq: 5 });
    clock.advance(LIVE_LIFECYCLE.expiryMs - 1);
    expect(publish(4, 4)).toEqual({ accepted: false, seq: 5 });
    expect(publish(5, 6)).toEqual({ accepted: false, seq: 5 });
    expect(feed.snapshot('home-a')[0]?.pose).toEqual(pose(5));
    clock.advance(1);
    expect(feed.snapshot('home-a')).toEqual([]);
  });

  it('sends at most ten poses a second per entity, the newest winning', () => {
    const { clock, heard, lease, watch } = setUp();
    watch();
    const { publish } = lease();
    for (let seq = 0; seq < 5; seq++) publish(seq, seq);
    const poses = () => heard.flatMap((m) => (m.type === 'pose' ? [m.entity.pose.position.x] : []));
    expect(poses()).toEqual([0]);
    clock.advance(1000 / LIVE_LIFECYCLE.updatesPerSecond - 1);
    expect(poses()).toEqual([0]);
    clock.advance(1);
    expect(poses()).toEqual([0, 4]);
    clock.advance(1000);
    publish(5, 5);
    expect(poses()).toEqual([0, 4, 5]);
  });

  it('keeps homes apart', () => {
    const { feed, heard, lease, watch } = setUp();
    watch('home-b');
    const { made, caller, entityId, publish } = lease('home-a');
    publish(0, 1);
    expect(feed.snapshot('home-b')).toEqual([]);
    expect(heard).toEqual([{ type: 'snapshot', entities: [] }]);
    const other = () =>
      feed.publish('home-b', made.leaseId, caller, {
        seq: 1,
        poses: [{ entityId, pose: pose(1) }],
      });
    expect(other()).toEqual({ accepted: false, seq: -1, expired: true });
  });

  it('lets only the lease that owns an entity update or remove it', () => {
    const { feed, lease } = setUp();
    const first = lease('home-a', 'alice');
    const second = lease('home-a', 'bob');
    first.publish(0, 1);
    const write = (caller: { owner: string; secret: string }, entityId: string) => () =>
      feed.publish('home-a', first.made.leaseId, caller, {
        seq: 9,
        poses: [{ entityId, pose: pose(9) }],
      });
    expect(refusal(write(second.caller, first.entityId)).status).toBe(403);
    expect(
      refusal(write({ owner: 'alice', secret: second.made.secret }, first.entityId)).status,
    ).toBe(403);
    expect(refusal(write(first.caller, second.entityId)).status).toBe(403);
    const removeOther = () =>
      feed.remove('home-a', second.made.leaseId, first.caller, first.entityId);
    expect(refusal(removeOther).status).toBe(403);
    expect(refusal(() => feed.remove('home-a', first.made.leaseId, second.caller)).status).toBe(
      403,
    );
    expect(feed.snapshot('home-a').map((e) => e.pose)).toEqual([pose(1)]);
  });

  it('removes an entity on delete and releases the lease with its last entity', () => {
    const { feed, heard, lease, watch } = setUp();
    watch();
    const { made, caller, entityId, publish } = lease();
    publish(0, 1);
    feed.remove('home-a', made.leaseId, caller, entityId);
    expect(heard.at(-1)).toEqual({ type: 'gone', entityId, reason: 'removed' });
    expect(publish(1, 2)).toEqual({ accepted: false, seq: -1, expired: true });
    expect(() => feed.remove('home-a', made.leaseId, caller)).not.toThrow();
  });

  it('shows an entity that shares again once, under its new id, also after its lease expired', () => {
    const { clock, feed, lease } = setUp();
    const first = lease();
    first.publish(0, 1);
    feed.remove('home-a', first.made.leaseId, first.caller);
    const again = lease();
    again.publish(0, 2);
    expect(feed.snapshot('home-a').map(({ entityId }) => entityId)).toEqual([again.entityId]);
    expect(again.entityId).not.toBe(first.entityId);
    clock.advance(LIVE_LIFECYCLE.expiryMs);
    const third = lease();
    third.publish(0, 3);
    expect(feed.snapshot('home-a').map(({ entityId }) => entityId)).toEqual([third.entityId]);
  });

  it('takes an entity off the feed on hide, and shows it again under the same id', () => {
    const { clock, feed, heard, lease, watch } = setUp();
    const { made, caller, entityId, publish } = lease();
    watch();
    publish(0, 1);
    feed.publish('home-a', made.leaseId, caller, { seq: 1, poses: [], hide: [entityId] });
    expect(heard.at(-1)).toEqual({ type: 'gone', entityId, reason: 'removed' });
    expect(feed.snapshot('home-a')).toEqual([]);
    const late: LiveMessage[] = [];
    feed.watch('home-a', (message) => late.push(message));
    expect(late).toEqual([{ type: 'snapshot', entities: [] }]);
    feed.publish('home-a', made.leaseId, caller, { seq: 2, poses: [], hide: [entityId] });
    clock.advance(LIVE_LIFECYCLE.expiryMs - 1);
    publish(3);
    clock.advance(LIVE_LIFECYCLE.expiryMs - 1);
    expect(heard.filter(({ type }) => type === 'gone')).toHaveLength(1);
    expect(late).toHaveLength(1);
    publish(4, 5);
    expect(heard.at(-1)).toMatchObject({ type: 'pose', entity: { entityId, pose: pose(5) } });
    expect(late.at(-1)).toMatchObject({ type: 'pose', entity: { entityId } });
    expect(feed.snapshot('home-a').map((entity) => entity.entityId)).toEqual([entityId]);
  });

  it('expires a hidden entity’s lease like any other, without a second goodbye', () => {
    const { clock, feed, heard, lease, watch } = setUp();
    const { made, caller, entityId, publish } = lease();
    watch();
    publish(0, 1);
    feed.publish('home-a', made.leaseId, caller, { seq: 1, poses: [], hide: [entityId] });
    clock.advance(LIVE_LIFECYCLE.expiryMs);
    expect(heard.map(({ type }) => type)).toEqual(['snapshot', 'pose', 'gone']);
    expect(publish(2, 3)).toEqual({ accepted: false, seq: -1, expired: true });
    expect(feed.snapshot('home-a')).toEqual([]);
  });

  it('lets only its own lease hide an entity or show it again, and hides a pending pose too', () => {
    const { clock, feed, heard, lease, watch } = setUp();
    const mine = lease();
    const theirs = lease('home-a', 'bob');
    watch();
    mine.publish(0, 1);
    mine.publish(1, 2);
    const hidden = { seq: 2, poses: [], hide: [mine.entityId] };
    feed.publish('home-a', mine.made.leaseId, mine.caller, hidden);
    clock.advance(1000);
    expect(heard.map(({ type }) => type)).toEqual(['snapshot', 'pose', 'gone']);
    theirs.publish(0, 7);
    const asTheirs = (body: LivePublish) =>
      refusal(() => feed.publish('home-a', theirs.made.leaseId, theirs.caller, body)).status;
    expect(asTheirs({ seq: 1, poses: [], hide: [mine.entityId] })).toBe(403);
    expect(asTheirs({ seq: 2, poses: [{ entityId: mine.entityId, pose: pose(9) }] })).toBe(403);
    expect(feed.snapshot('home-a').map((entity) => entity.entityId)).toEqual([theirs.entityId]);
  });

  it('never tells a viewer the lease, its secret or who publishes', () => {
    const { clock, heard, lease, watch } = setUp();
    watch();
    const { made, publish } = lease('home-a', 'alice@example');
    publish(0, 1);
    clock.advance(LIVE_LIFECYCLE.expiryMs);
    const told = JSON.stringify(heard);
    expect(heard.map((m) => m.type)).toEqual(['snapshot', 'pose', 'gone']);
    for (const secret of [made.leaseId, made.secret, 'alice']) expect(told).not.toContain(secret);
  });

  it('limits writes per lease and entities per home', () => {
    const { clock, feed, lease } = setUp();
    const { publish } = lease();
    for (let seq = 0; seq < LIVE_LIMITS.writesPerSecond; seq++) publish(seq, seq);
    const over = refusal(() => publish(100, 1));
    expect(over).toMatchObject({ status: 429, body: { kind: 'refused', reason: 'too-many' } });
    clock.advance(1000);
    expect(publish(101, 1).accepted).toBe(true);
    const crowd = { entities: Array.from({ length: 8 }, () => person) };
    for (let made = 1; made + 8 <= LIVE_LIMITS.entitiesPerHome; made += 8)
      feed.lease('home-a', 'alice', crowd);
    expect(refusal(() => feed.lease('home-a', 'alice', crowd)).status).toBe(429);
    expect(feed.lease('home-b', 'alice', crowd).entityIds).toHaveLength(8);
  });
});
