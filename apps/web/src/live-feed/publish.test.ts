import type { LivePublish } from '@my-home/shared/live';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LiveApi } from '../api/live';
import { nextWrite, readingOf, startSharing, TICK_MS, type LiveReading } from './publish';

const reading = (x: number, state?: 'tracking' | 'limited'): LiveReading => ({
  pose: { position: { x, y: 0, z: 0 }, yaw: 0 },
  ...(state && { quality: { state, confidence: 0.6 } }),
});

describe('what a publisher writes next', () => {
  it('writes a pose when it changed, also when only its quality did', () => {
    const first = nextWrite('me', undefined, reading(1, 'tracking'), 0, 1000);
    expect(first).toMatchObject({
      kind: 'pose',
      body: { poses: [{ entityId: 'me', quality: { state: 'tracking', confidence: 0.6 } }] },
    });
    expect(nextWrite('me', first?.shown, reading(1, 'tracking'), 100, 1000)).toBeNull();
    expect(nextWrite('me', first?.shown, reading(1, 'limited'), 100, 1000)?.kind).toBe('pose');
    expect(nextWrite('me', undefined, reading(1), 0, 1000)?.body).toEqual({
      poses: [{ entityId: 'me', pose: reading(1).pose }],
    });
  });

  it('hides a shown entity when there is no pose, once, and keeps the lease alive', () => {
    const hide = nextWrite('me', reading(1), null, 100, 1000);
    expect(hide).toEqual({ kind: 'hide', body: { poses: [], hide: ['me'] }, shown: undefined });
    expect(nextWrite('me', undefined, null, 100, 1000)).toBeNull();
    expect(nextWrite('me', undefined, null, 1000, 1000)).toEqual({
      kind: 'keepalive',
      body: { poses: [] },
      shown: undefined,
    });
    expect(nextWrite('me', reading(1), reading(1), 1000, 1000)?.kind).toBe('keepalive');
  });

  it('reads a bare pose as a reading without a quality', () => {
    expect(readingOf(reading(1).pose)).toEqual({ pose: reading(1).pose });
    expect(readingOf(reading(1, 'limited'))).toEqual(reading(1, 'limited'));
    expect(readingOf(null)).toBeNull();
  });
});

describe('a publisher that loses and finds its pose', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('keeps one lease and one entity id through a loss', async () => {
    const writes: LivePublish[] = [];
    const kinds: string[] = [];
    const api: LiveApi = {
      lease: vi.fn(async () => ({
        leaseId: 'lease-0001',
        secret: 'secret-secret-secret-secret',
        entityIds: ['phone-0001'],
        keepaliveMs: 1000,
        expiryMs: 5000,
        updatesPerSecond: 10,
      })),
      publish: vi.fn(async (_home: string, _lease: unknown, body: LivePublish) => {
        writes.push(body);
        return { accepted: true, seq: body.seq };
      }),
      release: vi.fn(async () => undefined),
    };
    let now: LiveReading | null = null;
    const stop = startSharing(
      {
        homeId: 'home',
        source: 'android-tracking',
        read: () => now,
        onState: () => {},
        onWrite: (kind) => kinds.push(kind),
      },
      api,
    );
    await vi.advanceTimersByTimeAsync(TICK_MS);
    expect(writes).toEqual([{ seq: 1, poses: [] }]);
    now = reading(1, 'tracking');
    await vi.advanceTimersByTimeAsync(TICK_MS);
    now = null;
    await vi.advanceTimersByTimeAsync(TICK_MS);
    await vi.advanceTimersByTimeAsync(1000);
    now = reading(2, 'tracking');
    await vi.advanceTimersByTimeAsync(TICK_MS);
    expect(kinds).toEqual(['keepalive', 'pose', 'hide', 'keepalive', 'pose']);
    expect(writes[2]).toEqual({ seq: 3, poses: [], hide: ['phone-0001'] });
    expect(writes[4]?.poses[0]).toMatchObject({ entityId: 'phone-0001' });
    expect(api.lease).toHaveBeenCalledTimes(1);
    stop();
    expect(api.release).toHaveBeenCalledTimes(1);
  });
});
