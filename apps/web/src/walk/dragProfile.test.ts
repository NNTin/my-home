import { describe, expect, it } from 'vitest';
import { createDragProfile, noDragProfile } from './dragProfile';

describe('the drag profile', () => {
  it('attributes each timed part and counts drags, commits and rebuilds', () => {
    const ticks = [0, 2, 10, 13, 20, 20.5];
    const profile = createDragProfile(() => ticks.shift() ?? 0);
    expect(profile.time('static', () => 'world')).toBe('world');
    expect(profile.time('dynamic', () => 3)).toBe(3);
    profile.time('collision', () => undefined);
    profile.count('drags');
    profile.count('drags');
    profile.count('commits');
    profile.count('rebuilds');
    expect(profile.report()).toEqual({
      drags: 2,
      commits: 1,
      rebuilds: 1,
      static: [2],
      dynamic: [3],
      collision: [0.5],
    });
  });

  it('records a part that throws and starts again empty after a reset', () => {
    let at = 0;
    const profile = createDragProfile(() => (at += 1));
    expect(() =>
      profile.time('static', () => {
        throw new Error('broken');
      }),
    ).toThrow('broken');
    expect(profile.report().static).toEqual([1]);
    profile.reset();
    expect(profile.report()).toEqual(noDragProfile.report());
  });

  it('hands out copies, so a report is not changed by later work', () => {
    const profile = createDragProfile(() => 0);
    const before = profile.report();
    profile.time('static', () => undefined);
    expect(before.static).toEqual([]);
  });

  it('outside perf mode runs the work and records nothing', () => {
    let ran = 0;
    expect(noDragProfile.on).toBe(false);
    expect(noDragProfile.time('static', () => (ran += 1))).toBe(1);
    noDragProfile.count('rebuilds');
    expect(noDragProfile.report()).toEqual({
      drags: 0,
      commits: 0,
      rebuilds: 0,
      static: [],
      dynamic: [],
      collision: [],
    });
  });
});
