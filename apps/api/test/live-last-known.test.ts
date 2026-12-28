import { HomeId } from '@my-home/shared';
import { LIVE_LAST_KNOWN, LIVE_LIFECYCLE, type LiveMessage } from '@my-home/shared/live';
import { describe, expect, it } from 'vitest';
import { liveFeed } from '../src/live/feed';
import { manualClock } from './live-clock';

const A = HomeId.parse('home-a');
const at = (x: number, z = 0, y = 0) => ({ position: { x, y, z }, levelId: 'souterrain' });
const pet = { category: 'pet' as const, source: 'camera-track' as const };
const person = { category: 'person' as const, source: 'walk' as const };

function setUp() {
  const clock = manualClock();
  const feed = liveFeed(clock);
  const heard: LiveMessage[] = [];
  feed.watch(A, (message) => heard.push(message));
  const phone = (owner = 'alice', entities: (typeof pet | typeof person)[] = [pet]) => {
    const made = feed.lease(A, owner, { entities });
    const caller = { owner, secret: made.secret };
    let seq = 0;
    const write = (poses: Record<number, ReturnType<typeof at>>, hide: number[] = []) =>
      feed.publish(A, made.leaseId, caller, {
        seq: seq++,
        poses: Object.entries(poses).map(([slot, pose]) => ({
          entityId: made.entityIds[Number(slot)] ?? '',
          pose,
          quality: { state: 'tracking' as const, confidence: 0.7 },
        })),
        ...(hide.length > 0 && { hide: hide.map((slot) => made.entityIds[slot] ?? '') }),
      });
    return { made, caller, ids: made.entityIds, write };
  };
  const gone = () => heard.flatMap((m) => (m.type === 'gone' ? [`${m.entityId} ${m.reason}`] : []));
  const states = () =>
    Object.fromEntries(feed.snapshot(A).map((entity) => [entity.entityId, entity.quality?.state]));
  return { clock, feed, heard, phone, gone, states };
}

describe('a pet’s last known place', () => {
  it('stays on the feed when the pet is hidden, with its place, its time and its confidence', () => {
    const { clock, feed, heard, phone, gone } = setUp();
    const { ids, write } = phone();
    write({ 0: at(3) });
    clock.advance(4000);
    write({}, [0]);
    expect(gone()).toEqual([]);
    const kept = {
      entityId: ids[0],
      category: 'pet',
      source: 'camera-track',
      pose: at(3),
      quality: { state: 'last-known', confidence: 0.7 },
      updatedAt: new Date(0).toISOString(),
    };
    expect(heard.at(-1)).toEqual({ type: 'pose', entity: kept });
    expect(feed.snapshot(A)).toEqual([kept]);
    const before = heard.length;
    write({}, [0]);
    expect(heard).toHaveLength(before);
  });

  it('keeps a place that was shown without a confidence free of one', () => {
    const { feed } = setUp();
    const made = feed.lease(A, 'alice', { entities: [{ ...pet, pose: at(2) }] });
    feed.remove(A, made.leaseId, { owner: 'alice', secret: made.secret });
    expect(feed.snapshot(A)[0]?.quality).toEqual({ state: 'last-known' });
  });

  it('is live again under the same id when its own phone sees the pet again', () => {
    const { clock, phone, gone, states } = setUp();
    const { ids, write } = phone();
    write({ 0: at(3) });
    write({}, [0]);
    clock.advance(1000);
    write({ 0: at(9) });
    clock.advance(200);
    expect(states()).toEqual({ [ids[0] ?? '']: 'tracking' });
    expect(gone()).toEqual([]);
  });

  it('outlives its lease, whether the lease expires or is released, and a person does not', () => {
    const { clock, feed, phone, gone, states } = setUp();
    const expiring = phone('alice', [pet, person]);
    expiring.write({ 0: at(3), 1: at(4) });
    clock.advance(LIVE_LIFECYCLE.expiryMs);
    expect(gone()).toEqual([`${expiring.ids[1]} expired`]);
    expect(states()).toEqual({ [expiring.ids[0] ?? '']: 'last-known' });
    const released = phone('bob');
    released.write({ 0: at(30) });
    feed.remove(A, released.made.leaseId, released.caller);
    expect(states()).toEqual({
      [expiring.ids[0] ?? '']: 'last-known',
      [released.ids[0] ?? '']: 'last-known',
    });
    expect(feed.size()).toMatchObject({ leases: 0, entities: 2 });
  });

  it('is kept for a home that nobody watches and no phone shares, and shown to the next viewer', () => {
    const clock = manualClock();
    const feed = liveFeed(clock);
    const made = feed.lease(A, 'alice', { entities: [{ ...pet, pose: at(2) }] });
    clock.advance(LIVE_LIFECYCLE.expiryMs);
    expect(feed.size()).toEqual({
      homes: 1,
      leases: 0,
      entities: 1,
      viewers: 0,
      doors: 0,
      status: 0,
    });
    const late: LiveMessage[] = [];
    feed.watch(A, (message) => late.push(message))();
    expect(late).toEqual([
      {
        type: 'snapshot',
        entities: [expect.objectContaining({ entityId: made.entityIds[0], pose: at(2) })],
      },
    ]);
    expect(feed.size().homes).toBe(1);
  });

  it('leaves nothing of a pet that was never shown, or of one removed entity among others', () => {
    const { feed, phone, gone } = setUp();
    const quiet = phone();
    feed.remove(A, quiet.made.leaseId, quiet.caller);
    expect(feed.snapshot(A)).toEqual([]);
    expect(gone()).toEqual([]);
    expect(feed.size().entities).toBe(0);
  });
});

describe('a pet seen again by another lease', () => {
  const reach = (seconds: number) => LIVE_LAST_KNOWN.reachM + LIVE_LAST_KNOWN.reachMPerS * seconds;

  it('replaces the last known pet it can have walked from, and not one beyond that', () => {
    const { clock, feed, phone, gone, states } = setUp();
    const first = phone();
    first.write({ 0: at(0) });
    feed.remove(A, first.made.leaseId, first.caller);
    clock.advance(2000);
    const far = phone('bob');
    far.write({ 0: at(reach(2) + 0.01) });
    expect(gone()).toEqual([]);
    const near = phone('carol');
    near.write({ 0: at(reach(2)) });
    expect(gone()).toEqual([`${first.ids[0]} replaced`]);
    clock.advance(200);
    expect(states()).toEqual({
      [far.ids[0] ?? '']: 'tracking',
      [near.ids[0] ?? '']: 'tracking',
    });
  });

  it('measures the way in all three directions, and replaces the nearest of several', () => {
    const { feed, phone, gone } = setUp();
    const rests = (owner: string, x: number, z: number, y = 0) => {
      const made = phone(owner);
      made.write({ 0: at(x, z, y) });
      feed.remove(A, made.made.leaseId, made.caller);
      return made.ids[0];
    };
    rests('alice', 0, 0, 2.6);
    rests('bob', -1.2, 0);
    const nearest = rests('carol', 0.5, 0.5);
    rests('dave', 0.2, -1.2);
    expect(gone()).toEqual([]);
    phone('erin').write({ 0: at(0.2, 0.2) });
    expect(gone()).toEqual([`${nearest} replaced`]);
  });

  it('measures the height between two places that are both above the floor', () => {
    const { feed, phone, gone } = setUp();
    const first = phone();
    first.write({ 0: at(0, 0, 2) });
    feed.remove(A, first.made.leaseId, first.caller);
    phone('bob').write({ 0: at(0, 0, 2) });
    expect(gone()).toEqual([`${first.ids[0]} replaced`]);
  });

  it('counts the reach from the time the pet was last seen, not from the start of the feed', () => {
    const { clock, feed, phone, gone } = setUp();
    clock.advance(60_000);
    const first = phone();
    first.write({ 0: at(0) });
    feed.remove(A, first.made.leaseId, first.caller);
    clock.advance(2000);
    phone('bob').write({ 0: at(reach(2) + 0.01) });
    expect(gone()).toEqual([]);
  });

  it('replaces at once when the lease comes with the pet’s place', () => {
    const { feed, phone, gone } = setUp();
    const first = phone();
    first.write({ 0: at(1) });
    feed.remove(A, first.made.leaseId, first.caller);
    const made = feed.lease(A, 'bob', { entities: [{ ...pet, pose: at(1.2) }] });
    expect(gone()).toEqual([`${first.ids[0]} replaced`]);
    expect(feed.snapshot(A).map(({ entityId }) => entityId)).toEqual([made.entityIds[0]]);
  });

  it('does not replace on a later place of a pet that is already shown, nor a person’s place', () => {
    const { feed, phone, gone } = setUp();
    const first = phone();
    first.write({ 0: at(0) });
    feed.remove(A, first.made.leaseId, first.caller);
    const second = phone('bob', [pet, person]);
    second.write({ 0: at(40) });
    second.write({ 0: at(0.1), 1: at(0) });
    expect(gone()).toEqual([]);
  });

  it('takes the place of a pet that rests in a living lease, which can still show that pet again', () => {
    const { clock, phone, gone, states } = setUp();
    const { ids, write } = phone('alice', [pet, pet]);
    write({ 0: at(0) });
    write({}, [0]);
    write({ 1: at(0.3) });
    expect(gone()).toEqual([`${ids[0]} replaced`]);
    clock.advance(200);
    write({ 0: at(5) });
    clock.advance(200);
    expect(states()).toEqual({ [ids[0] ?? '']: 'tracking', [ids[1] ?? '']: 'tracking' });
  });
});

describe('the last known places of a home', () => {
  it('are at most perHome, the one seen longest ago going first', () => {
    const { clock, feed, phone, gone, states } = setUp();
    const leases = [];
    for (let n = 0; n <= LIVE_LAST_KNOWN.perHome; n++) {
      const made = phone(`phone-${n}`);
      made.write({ 0: at(n * 1000) });
      feed.remove(A, made.made.leaseId, made.caller);
      leases.push(made);
      if (n === LIVE_LAST_KNOWN.perHome - 1) expect(gone()).toEqual([]);
      clock.advance(1000);
    }
    expect(gone()).toEqual([`${leases[0]?.ids[0]} expired`]);
    expect(Object.keys(states())).toHaveLength(LIVE_LAST_KNOWN.perHome);
    expect(states()[leases[0]?.ids[0] ?? '']).toBeUndefined();
  });

  it('let the one seen longest ago go first, though its lease came later', () => {
    const { clock, feed, phone, gone } = setUp();
    clock.advance(1000);
    const first = phone('first');
    first.write({ 0: at(0) });
    const later = [];
    for (let n = 1; n <= LIVE_LAST_KNOWN.perHome; n++) {
      clock.advance(400);
      first.write({ 0: at(0) });
      const made = phone(`phone-${n}`);
      made.write({ 0: at(n * 1000) });
      feed.remove(A, made.made.leaseId, made.caller);
      later.push(made);
    }
    clock.advance(400);
    first.write({ 0: at(0) });
    feed.remove(A, first.made.leaseId, first.caller);
    expect(gone()).toEqual([`${later[0]?.ids[0]} expired`]);
  });
});
