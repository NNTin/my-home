import { afterEach, describe, expect, it, vi } from 'vitest';
import { sharedSession, shareSession } from './sharing';
import { shareTracking } from './xr-live';

const stops = vi.hoisted(() => [] as ReturnType<typeof vi.fn>[]);
vi.mock('../../live-feed/publish', () => ({
  startSharing: () => {
    const stop = vi.fn();
    stops.push(stop);
    return stop;
  },
}));

const FLOOR = { y: 0, levelId: 'souterrain' };
const tracked = () => ({ position: null, checked: false, steady: false, score: null });

afterEach(() => {
  shareSession(null);
  stops.length = 0;
});

describe('Share position in Locate', () => {
  it('cancels the sharing interval at once when Stop sharing is pressed', () => {
    const row = document.createElement('div');
    shareTracking(row, 'home', FLOOR, tracked, { pose: 0, hide: 0, keepalive: 0 });
    const toggle = row.querySelector('button');
    expect(sharedSession()).toBeNull();
    toggle?.click();
    const first = sharedSession();
    expect(first).toMatchObject({ homeId: 'home', floor: FLOOR });
    expect(first?.signal.aborted).toBe(false);
    expect(toggle?.textContent).toBe('Stop sharing');
    toggle?.click();
    expect(first?.signal.aborted).toBe(true);
    expect(sharedSession()).toBeNull();
    expect(stops[0]).toHaveBeenCalledOnce();
    toggle?.click();
    const second = sharedSession();
    expect(second?.homeId).toBe('home');
    expect(second?.signal).not.toBe(first?.signal);
    expect(second?.signal.aborted).toBe(false);
  });

  it('cancels the interval when Locate ends while sharing', () => {
    const row = document.createElement('div');
    const sharing = shareTracking(
      row,
      'home',
      FLOOR,
      tracked,
      { pose: 0, hide: 0, keepalive: 0 },
      true,
    );
    const { signal } = sharedSession() ?? {};
    expect(signal?.aborted).toBe(false);
    sharing.end();
    expect(signal?.aborted).toBe(true);
    expect(sharedSession()).toBeNull();
  });
});
