import { describe, expect, it, vi } from 'vitest';
import type { Figure } from './figure';
import { figureFeed } from './figureFeed';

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

  it('announces a tracked figure at once, and the next one 100 ms later at the earliest', () => {
    const feed = figureFeed(start);
    const first = { ...start, x: 1 };
    const second = { ...start, x: 2 };
    feed.track(first, 1000);
    expect(feed.published()).toBe(first);
    feed.track(second, 1099);
    expect(feed.published()).toBe(first);
    feed.track(second, 1100);
    expect(feed.published()).toBe(second);
  });
});
