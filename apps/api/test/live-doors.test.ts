import { HomeId } from '@my-home/shared';
import { LIVE_DOORS, type LiveMessage } from '@my-home/shared/live';
import { describe, expect, it } from 'vitest';
import { liveFeed } from '../src/live/feed';
import { manualClock } from './live-clock';

const A = HomeId.parse('home-a');
const B = HomeId.parse('home-b');

function setUp() {
  const clock = manualClock();
  const feed = liveFeed(clock);
  const heard: LiveMessage[] = [];
  const stop = feed.watch(A, (message) => heard.push(message));
  return { clock, feed, heard, stop };
}

describe('live doors in the feed', () => {
  it('keeps only the latest angle of each door, with the time the api heard it, and never expires it', () => {
    const { clock, feed, heard } = setUp();
    feed.observeDoor(A, 'door-a', { angle: 30, confidence: 0.8 });
    clock.advance(60_000);
    const latest = feed.observeDoor(A, 'door-a', { angle: 85, confidence: 0.7 });
    feed.observeDoor(A, 'door-b', { angle: 0, confidence: 0.9 });
    expect(latest).toEqual({
      openingId: 'door-a',
      angle: 85,
      confidence: 0.7,
      observedAt: new Date(60_000).toISOString(),
    });
    clock.advance(24 * 3600_000);
    expect(feed.doors(A)).toEqual([latest, expect.objectContaining({ openingId: 'door-b' })]);
    expect(heard.filter(({ type }) => type === 'door')).toHaveLength(3);
    expect(feed.doors(B)).toEqual([]);
  });

  it('gives a new viewer the doors in its snapshot, and leaves them out when there are none', () => {
    const { feed } = setUp();
    const late: LiveMessage[] = [];
    feed.watch(B, (message) => late.push(message));
    expect(late).toEqual([{ type: 'snapshot', entities: [] }]);
    const door = feed.observeDoor(B, 'door-a', { angle: 60, confidence: 0.75 });
    const later: LiveMessage[] = [];
    feed.watch(B, (message) => later.push(message));
    expect(later).toEqual([{ type: 'snapshot', entities: [], doors: [door] }]);
    expect(feed.whole(B)).toEqual({ entities: [], doors: [door] });
  });

  it('forgets a door once, tells the viewers, and then lets the home go', () => {
    const { feed, heard, stop } = setUp();
    feed.observeDoor(A, 'door-a', { angle: 30, confidence: 0.8 });
    stop();
    expect(feed.size()).toMatchObject({ homes: 0, doors: 1 });
    const again: LiveMessage[] = [];
    const stopAgain = feed.watch(A, (message) => again.push(message));
    expect(feed.forgetDoor(A, 'door-a')).toBe(true);
    expect(feed.forgetDoor(A, 'door-a')).toBe(false);
    expect(feed.forgetDoor(B, 'door-a')).toBe(false);
    expect(again.at(-1)).toEqual({ type: 'door-gone', openingId: 'door-a' });
    expect(heard.some(({ type }) => type === 'door-gone')).toBe(false);
    stopAgain();
    expect(feed.size()).toEqual({
      homes: 0,
      leases: 0,
      entities: 0,
      viewers: 0,
      doors: 0,
      status: 0,
    });
  });

  it('refuses more door writes a second per home than the limit, and takes them again later', () => {
    const { clock, feed } = setUp();
    for (let n = 0; n < LIVE_DOORS.writesPerSecond; n++)
      feed.observeDoor(A, 'door-a', { angle: n, confidence: 0.8 });
    expect(() => feed.observeDoor(A, 'door-a', { angle: 50, confidence: 0.8 })).toThrow(
      /At most 10 writes a second of doors per home/,
    );
    expect(feed.doors(A)[0]?.angle).toBe(LIVE_DOORS.writesPerSecond - 1);
    expect(() => feed.observeDoor(B, 'door-a', { angle: 50, confidence: 0.8 })).not.toThrow();
    clock.advance(1000 / LIVE_DOORS.writesPerSecond);
    expect(feed.observeDoor(A, 'door-a', { angle: 50, confidence: 0.8 }).angle).toBe(50);
  });

  it('counts a forget as a write, and keeps the limit when the last door is forgotten', () => {
    const { feed } = setUp();
    const writes = () => {
      feed.observeDoor(A, 'door-a', { angle: 30, confidence: 0.8 });
      feed.forgetDoor(A, 'door-a');
    };
    for (let n = 0; n < LIVE_DOORS.writesPerSecond / 2; n++) writes();
    expect(feed.doors(A)).toEqual([]);
    expect(() => feed.observeDoor(A, 'door-a', { angle: 30, confidence: 0.8 })).toThrow(
      /At most 10 writes a second of doors per home/,
    );
    expect(feed.forgetDoor(A, 'door-a')).toBe(false);
  });
});
