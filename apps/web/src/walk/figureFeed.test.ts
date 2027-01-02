import { describe, expect, it, vi } from 'vitest';
import type { Figure } from './figure';
import { figureFeed, TRACK_INTERVAL_MS } from './figureFeed';

const start: Figure = { x: 0.5, z: 0, y: -1.2, levelId: 'souterrain', yaw: 0, pitch: 0 };

describe('the feed of the figure the page shows', () => {
  it('shows the start, then each figure announced, to those who still listen', () => {
    const feed = figureFeed(start);
    const heard = vi.fn();
    const stop = feed.subscribe(heard);
    expect(feed.published()).toBe(start);
    const next = { ...start, x: 1 };
    feed.announce(next);
    expect(feed.published()).toBe(next);
    expect(heard).toHaveBeenCalledTimes(1);
    stop();
    feed.announce(start);
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it('announces a tracked figure at once, and the next one 250 ms later at the earliest', () => {
    const feed = figureFeed(start);
    const first = { ...start, x: 1 };
    const second = { ...start, x: 2 };
    feed.track(first, 1000);
    expect(feed.published()).toBe(first);
    feed.track(second, 1000 + TRACK_INTERVAL_MS - 1);
    expect(feed.published()).toBe(first);
    feed.track(second, 1000 + TRACK_INTERVAL_MS);
    expect(feed.published()).toBe(second);
  });

  it('tells the HUD of an AR pose of each frame four times a second, and is tracking until the poses stop', () => {
    const feed = figureFeed(start);
    const heard = vi.fn();
    feed.subscribe(heard);
    for (let t = 0; t < 2000; t += 1000 / 30) feed.track({ ...start, x: t / 1000 }, t);
    expect(TRACK_INTERVAL_MS).toBe(250);
    expect(heard).toHaveBeenCalledTimes(8);
    expect(feed.tracking(2000)).toBe(true);
    expect(feed.tracking(2000 + TRACK_INTERVAL_MS)).toBe(false);
  });
});
