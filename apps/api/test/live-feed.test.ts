import { HomeId } from '@my-home/shared';
import {
  LIVE_LIFECYCLE,
  LIVE_LIMITS,
  type LiveMessage,
  type LivePublish,
} from '@my-home/shared/live';
import { describe, expect, it, vi } from 'vitest';
import { HttpProblem } from '../src/core/errors';
import { liveFeed, systemClock } from '../src/live/feed';
import { manualClock } from './live-clock';

const A = HomeId.parse('home-a');
const B = HomeId.parse('home-b');
const pose = (x: number) => ({ position: { x, y: 0, z: 0 }, yaw: 0 });
const person = { category: 'person' as const, source: 'walk' as const };
const walker = { entities: [person] };

function setUp() {
  const clock = manualClock();
  const feed = liveFeed(clock);
  const heard: LiveMessage[] = [];
  const lease = (homeId: HomeId = A, owner = 'alice') => {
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
    watch: (homeId: HomeId = A) => feed.watch(homeId, (m) => heard.push(m)),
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
    const made = feed.lease(A, 'alice', {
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
    expect(feed.snapshot(A)).toEqual([shown]);
    const quiet = feed.lease(A, 'bob', walker);
    expect(heard).toHaveLength(2);
    expect(feed.snapshot(A).map(({ entityId }) => entityId)).not.toContain(quiet.entityIds[0]);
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
    expect(feed.snapshot(A)).toHaveLength(1);
  });

  it('tells a viewer nothing more once it has stopped watching, and keeps no trace of it', () => {
    const { clock, feed, heard, lease, watch } = setUp();
    const stop = watch();
    const { made, caller, publish } = lease();
    publish(0, 1);
    stop();
    expect(feed.size().viewers).toBe(0);
    clock.advance(1000 / LIVE_LIFECYCLE.updatesPerSecond);
    publish(1, 2);
    clock.advance(1000 / LIVE_LIFECYCLE.updatesPerSecond);
    expect(heard.map((m) => m.type)).toEqual(['snapshot', 'pose']);
    feed.remove(A, made.leaseId, caller);
    expect(feed.size()).toEqual({
      homes: 0,
      leases: 0,
      entities: 0,
      viewers: 0,
      doors: 0,
      status: 0,
    });
  });

  it('shows an entity only once it has a pose', () => {
    const { feed, heard, lease, watch } = setUp();
    watch();
    lease();
    expect(feed.snapshot(A)).toEqual([]);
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
    expect(feed.snapshot(A)).toHaveLength(1);
    clock.advance(1);
    expect(feed.snapshot(A)).toEqual([]);
    expect(heard.at(-1)).toEqual({ type: 'gone', entityId, reason: 'expired' });
    expect(publish(2, 3)).toEqual({ outcome: 'expired', accepted: false, seq: -1, expired: true });
  });

  it('discards out-of-order sequence numbers without renewing the lease', () => {
    const { clock, feed, lease } = setUp();
    const { publish } = lease();
    expect(publish(5, 5)).toEqual({ outcome: 'accepted', accepted: true, seq: 5 });
    clock.advance(LIVE_LIFECYCLE.expiryMs - 1);
    expect(publish(4, 4)).toEqual({ outcome: 'stale', accepted: false, seq: 5 });
    expect(publish(5, 6)).toEqual({ outcome: 'stale', accepted: false, seq: 5 });
    expect(feed.snapshot(A)[0]?.pose).toEqual(pose(5));
    clock.advance(1);
    expect(feed.snapshot(A)).toEqual([]);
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
    watch(B);
    const { made, caller, entityId, publish } = lease(A);
    publish(0, 1);
    expect(feed.snapshot(B)).toEqual([]);
    expect(heard).toEqual([{ type: 'snapshot', entities: [] }]);
    const other = () =>
      feed.publish(B, made.leaseId, caller, {
        seq: 1,
        poses: [{ entityId, pose: pose(1) }],
      });
    expect(other()).toEqual({ outcome: 'expired', accepted: false, seq: -1, expired: true });
  });

  it('lets only the lease that owns an entity update or remove it', () => {
    const { feed, lease } = setUp();
    const first = lease(A, 'alice');
    const second = lease(A, 'bob');
    first.publish(0, 1);
    const write = (caller: { owner: string; secret: string }, entityId: string) => () =>
      feed.publish(A, first.made.leaseId, caller, {
        seq: 9,
        poses: [{ entityId, pose: pose(9) }],
      });
    expect(refusal(write(second.caller, first.entityId)).status).toBe(403);
    expect(
      refusal(write({ owner: 'alice', secret: second.made.secret }, first.entityId)).status,
    ).toBe(403);
    expect(refusal(write(first.caller, second.entityId)).status).toBe(403);
    const removeOther = () => feed.remove(A, second.made.leaseId, first.caller, first.entityId);
    expect(refusal(removeOther).status).toBe(403);
    expect(refusal(() => feed.remove(A, first.made.leaseId, second.caller)).status).toBe(403);
    expect(feed.snapshot(A).map((e) => e.pose)).toEqual([pose(1)]);
  });

  it('removes an entity on delete and releases the lease with its last entity', () => {
    const { feed, heard, lease, watch } = setUp();
    watch();
    const { made, caller, entityId, publish } = lease();
    publish(0, 1);
    feed.remove(A, made.leaseId, caller, entityId);
    expect(heard.at(-1)).toEqual({ type: 'gone', entityId, reason: 'removed' });
    expect(publish(1, 2)).toEqual({ outcome: 'expired', accepted: false, seq: -1, expired: true });
    expect(() => feed.remove(A, made.leaseId, caller)).not.toThrow();
  });

  it('shows an entity that shares again once, under its new id, also after its lease expired', () => {
    const { clock, feed, lease } = setUp();
    const first = lease();
    first.publish(0, 1);
    feed.remove(A, first.made.leaseId, first.caller);
    const again = lease();
    again.publish(0, 2);
    expect(feed.snapshot(A).map(({ entityId }) => entityId)).toEqual([again.entityId]);
    expect(again.entityId).not.toBe(first.entityId);
    clock.advance(LIVE_LIFECYCLE.expiryMs);
    const third = lease();
    third.publish(0, 3);
    expect(feed.snapshot(A).map(({ entityId }) => entityId)).toEqual([third.entityId]);
  });

  it('takes an entity off the feed on hide, and shows it again under the same id', () => {
    const { clock, feed, heard, lease, watch } = setUp();
    const { made, caller, entityId, publish } = lease();
    watch();
    publish(0, 1);
    feed.publish(A, made.leaseId, caller, { seq: 1, poses: [], hide: [entityId] });
    expect(heard.at(-1)).toEqual({ type: 'gone', entityId, reason: 'removed' });
    expect(feed.snapshot(A)).toEqual([]);
    const late: LiveMessage[] = [];
    feed.watch(A, (message) => late.push(message));
    expect(late).toEqual([{ type: 'snapshot', entities: [] }]);
    feed.publish(A, made.leaseId, caller, { seq: 2, poses: [], hide: [entityId] });
    clock.advance(LIVE_LIFECYCLE.expiryMs - 1);
    publish(3);
    clock.advance(LIVE_LIFECYCLE.expiryMs - 1);
    expect(heard.filter(({ type }) => type === 'gone')).toHaveLength(1);
    expect(late).toHaveLength(1);
    publish(4, 5);
    expect(heard.at(-1)).toMatchObject({ type: 'pose', entity: { entityId, pose: pose(5) } });
    expect(late.at(-1)).toMatchObject({ type: 'pose', entity: { entityId } });
    expect(feed.snapshot(A).map((entity) => entity.entityId)).toEqual([entityId]);
  });

  it('expires a hidden entity’s lease like any other, without a second goodbye', () => {
    const { clock, feed, heard, lease, watch } = setUp();
    const { made, caller, entityId, publish } = lease();
    watch();
    publish(0, 1);
    feed.publish(A, made.leaseId, caller, { seq: 1, poses: [], hide: [entityId] });
    clock.advance(LIVE_LIFECYCLE.expiryMs);
    expect(heard.map(({ type }) => type)).toEqual(['snapshot', 'pose', 'gone']);
    expect(publish(2, 3)).toEqual({ outcome: 'expired', accepted: false, seq: -1, expired: true });
    expect(feed.snapshot(A)).toEqual([]);
  });

  it('lets only its own lease hide an entity or show it again, and hides a pending pose too', () => {
    const { clock, feed, heard, lease, watch } = setUp();
    const mine = lease();
    const theirs = lease(A, 'bob');
    watch();
    mine.publish(0, 1);
    mine.publish(1, 2);
    const hidden = { seq: 2, poses: [], hide: [mine.entityId] };
    feed.publish(A, mine.made.leaseId, mine.caller, hidden);
    clock.advance(1000);
    expect(heard.map(({ type }) => type)).toEqual(['snapshot', 'pose', 'gone']);
    theirs.publish(0, 7);
    const asTheirs = (body: LivePublish) =>
      refusal(() => feed.publish(A, theirs.made.leaseId, theirs.caller, body)).status;
    expect(asTheirs({ seq: 1, poses: [], hide: [mine.entityId] })).toBe(403);
    expect(asTheirs({ seq: 2, poses: [{ entityId: mine.entityId, pose: pose(9) }] })).toBe(403);
    expect(feed.snapshot(A).map((entity) => entity.entityId)).toEqual([theirs.entityId]);
  });

  it('never tells a viewer the lease, its secret or who publishes', () => {
    const { clock, heard, lease, watch } = setUp();
    watch();
    const { made, publish } = lease(A, 'alice@example');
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
      feed.lease(A, 'alice', crowd);
    expect(refusal(() => feed.lease(A, 'alice', crowd)).status).toBe(429);
    expect(feed.lease(B, 'alice', crowd).entityIds).toHaveLength(8);
  });

  it('expires a lease that came with a pose and was never written', () => {
    const { clock, feed, heard, watch } = setUp();
    watch();
    const made = feed.lease(A, 'alice', { entities: [{ ...person, pose: pose(1) }] });
    const [entityId] = made.entityIds;
    clock.advance(LIVE_LIFECYCLE.expiryMs - 1);
    expect(feed.snapshot(A)).toHaveLength(1);
    clock.advance(1);
    expect(heard.at(-1)).toEqual({ type: 'gone', entityId, reason: 'expired' });
    expect(feed.size()).toEqual({
      homes: 1,
      leases: 0,
      entities: 0,
      viewers: 1,
      doors: 0,
      status: 0,
    });
  });

  it('keeps the other entity of a lease when one is removed, in the snapshot and in later poses', () => {
    const { clock, feed, heard, watch } = setUp();
    const made = feed.lease(A, 'alice', { entities: [person, person] });
    const caller = { owner: 'alice', secret: made.secret };
    const [first = '', second = ''] = made.entityIds;
    const both = (seq: number, x: number) =>
      feed.publish(A, made.leaseId, caller, {
        seq,
        poses: [first, second].map((entityId) => ({ entityId, pose: pose(x) })),
      });
    both(0, 1);
    watch();
    feed.remove(A, made.leaseId, caller, first);
    expect(heard.at(-1)).toEqual({ type: 'gone', entityId: first, reason: 'removed' });
    expect(feed.snapshot(A).map(({ entityId }) => entityId)).toEqual([second]);
    clock.advance(1000);
    const later = feed.publish(A, made.leaseId, caller, {
      seq: 1,
      poses: [{ entityId: second, pose: pose(2) }],
    });
    expect(later).toEqual({ outcome: 'accepted', accepted: true, seq: 1 });
    expect(heard.at(-1)).toMatchObject({
      type: 'pose',
      entity: { entityId: second, pose: pose(2) },
    });
    expect(refusal(() => both(2, 3)).status).toBe(403);
    expect(feed.size()).toMatchObject({ leases: 1, entities: 1 });
  });

  it('refills a lease’s writes at writesPerSecond: none 1 ms after the last token, one after 1000 / rate ms', () => {
    const exhausted = () => {
      const { clock, lease } = setUp();
      const { publish } = lease();
      for (let seq = 0; seq < LIVE_LIMITS.writesPerSecond; seq++) publish(seq);
      return { clock, publish };
    };
    const early = exhausted();
    early.clock.advance(1);
    expect(refusal(() => early.publish(100)).status).toBe(429);
    const refilled = exhausted();
    refilled.clock.advance(1000 / LIVE_LIMITS.writesPerSecond);
    expect(refilled.publish(100).outcome).toBe('accepted');
    expect(refusal(() => refilled.publish(101)).status).toBe(429);
  });

  it('sends a pose at once when exactly 1000 / updatesPerSecond ms have passed since the last', () => {
    const { clock, heard, lease, watch } = setUp();
    watch();
    const { publish } = lease();
    publish(0, 1);
    clock.advance(1000 / LIVE_LIFECYCLE.updatesPerSecond);
    publish(1, 2);
    expect(heard.filter(({ type }) => type === 'pose')).toHaveLength(2);
  });

  it('takes exactly entitiesPerHome entities in a home, and refuses one more', () => {
    const { feed } = setUp();
    const of = (count: number) => ({ entities: Array.from({ length: count }, () => person) });
    const full = LIVE_LIMITS.entitiesPerHome;
    const perLease = LIVE_LIMITS.entitiesPerLease;
    for (let held = 0; held + perLease < full; held += perLease)
      feed.lease(A, 'alice', of(perLease));
    feed.lease(A, 'alice', of(full % perLease || perLease));
    expect(feed.size().entities).toBe(full);
    expect(refusal(() => feed.lease(A, 'alice', of(1))).status).toBe(429);
    expect(feed.size().entities).toBe(full);
  });

  it('leaves nothing behind for a home without a lease or a viewer', () => {
    const { clock, feed, lease, watch } = setUp();
    const none = { homes: 0, leases: 0, entities: 0, viewers: 0, doors: 0, status: 0 };
    watch(B)();
    expect(feed.size()).toEqual(none);
    const removed = lease(B);
    feed.remove(B, removed.made.leaseId, removed.caller, removed.entityId);
    expect(feed.size()).toEqual(none);
    lease(B).publish(0, 1);
    clock.advance(LIVE_LIFECYCLE.expiryMs);
    expect(feed.size()).toEqual(none);
    const crowd = {
      entities: Array.from({ length: LIVE_LIMITS.entitiesPerHome + 1 }, () => person),
    };
    expect(refusal(() => feed.lease(B, 'alice', crowd)).status).toBe(429);
    expect(feed.size()).toEqual(none);
  });

  it('names the reason of each refusal', () => {
    const { feed, lease } = setUp();
    const mine = lease(A, 'alice');
    const theirs = lease(A, 'bob');
    const message = (run: () => unknown) => refusal(run).body;
    mine.publish(0);
    expect(
      message(() => feed.publish(A, mine.made.leaseId, theirs.caller, { seq: 1, poses: [] })),
    ).toMatchObject({ message: 'This lease belongs to another publisher' });
    const foreign = `Entity "${theirs.entityId}" is not this lease's`;
    expect(
      message(() =>
        feed.publish(A, mine.made.leaseId, mine.caller, {
          seq: 2,
          poses: [],
          hide: [theirs.entityId],
        }),
      ),
    ).toMatchObject({ message: foreign });
    expect(
      message(() => feed.remove(A, mine.made.leaseId, mine.caller, theirs.entityId)),
    ).toMatchObject({ message: foreign });
    const busy = lease(B);
    for (let seq = 0; seq < LIVE_LIMITS.writesPerSecond; seq++) busy.publish(seq);
    expect(message(() => busy.publish(99))).toMatchObject({
      message: `At most ${LIVE_LIMITS.writesPerSecond} writes a second per lease`,
    });
    const crowd = {
      entities: Array.from({ length: LIVE_LIMITS.entitiesPerHome + 1 }, () => person),
    };
    expect(message(() => feed.lease(A, 'alice', crowd))).toMatchObject({
      message: `At most ${LIVE_LIMITS.entitiesPerHome} live entities a home`,
    });
  });

  it('shows the quality a write carries, and drops it with the next write that has none', () => {
    const { feed, lease } = setUp();
    const { made, caller, entityId } = lease();
    const write = (seq: number, quality?: { state: 'tracking' | 'limited' }) =>
      feed.publish(A, made.leaseId, caller, {
        seq,
        poses: [{ entityId, pose: pose(seq), ...(quality && { quality }) }],
      });
    write(0, { state: 'limited' });
    expect(feed.snapshot(A)[0]?.quality).toEqual({ state: 'limited' });
    write(1);
    expect(feed.snapshot(A)[0]).not.toHaveProperty('quality');
  });
});

describe('the system clock', () => {
  it('tells the time, runs a callback after its delay unless cancelled, and never keeps the process alive', () => {
    vi.useFakeTimers({ now: 1234 });
    try {
      expect(systemClock.now()).toBe(1234);
      const ran: string[] = [];
      const unref = vi.spyOn(globalThis, 'setTimeout');
      systemClock.after(10, () => ran.push('kept'));
      const cancel = systemClock.after(10, () => ran.push('cancelled'));
      cancel();
      vi.advanceTimersByTime(9);
      expect(ran).toEqual([]);
      vi.advanceTimersByTime(1);
      expect(ran).toEqual(['kept']);
      const timer = unref.mock.results[0]?.value as { hasRef(): boolean } | undefined;
      expect(timer?.hasRef()).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
});
