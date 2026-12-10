import type { LivePublish } from '@my-home/shared/live';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LiveApi } from '../api/live';
import {
  afterFailure,
  nextWrite,
  NOTHING_SENT,
  readingOf,
  startSharing,
  TICK_MS,
  type LiveReading,
  type Sent,
} from './publish';

const reading = (x: number, state?: 'tracking' | 'limited'): LiveReading => ({
  pose: { position: { x, y: 0, z: 0 }, yaw: 0 },
  ...(state && { quality: { state, confidence: 0.6 } }),
});

const shown = (x: number): Sent => ({ reading: reading(x), visible: true });

describe('what a publisher writes next', () => {
  it('writes a pose when it changed, also when only its quality did', () => {
    const first = nextWrite('me', NOTHING_SENT, reading(1, 'tracking'), 0, 1000);
    if (!first) throw new Error('the first reading is written');
    expect(first).toMatchObject({
      kind: 'pose',
      body: { poses: [{ entityId: 'me', quality: { state: 'tracking', confidence: 0.6 } }] },
    });
    expect(first.sent.visible).toBe(true);
    expect(nextWrite('me', first.sent, reading(1, 'tracking'), 100, 1000)).toBeNull();
    expect(nextWrite('me', first.sent, reading(1, 'limited'), 100, 1000)?.kind).toBe('pose');
    expect(nextWrite('me', NOTHING_SENT, reading(1), 0, 1000)?.body).toEqual({
      poses: [{ entityId: 'me', pose: reading(1).pose }],
    });
  });

  it('hides a shown entity when there is no pose, once, and keeps the lease alive', () => {
    const hide = nextWrite('me', shown(1), null, 100, 1000);
    expect(hide).toEqual({ kind: 'hide', body: { poses: [], hide: ['me'] }, sent: NOTHING_SENT });
    expect(nextWrite('me', NOTHING_SENT, null, 100, 1000)).toBeNull();
    expect(nextWrite('me', NOTHING_SENT, null, 1000, 1000)).toEqual({
      kind: 'keepalive',
      body: { poses: [] },
      sent: NOTHING_SENT,
    });
    expect(nextWrite('me', shown(1), reading(1), 1000, 1000)?.kind).toBe('keepalive');
  });

  it('still hides after a failed write, and writes the pose again after a failed hide', () => {
    const unsure = afterFailure('keepalive', shown(1));
    expect(unsure).toEqual({ reading: undefined, visible: true });
    expect(nextWrite('me', unsure, null, 100, 1000)?.kind).toBe('hide');
    expect(nextWrite('me', unsure, reading(1), 100, 1000)?.kind).toBe('pose');
    expect(afterFailure('pose', NOTHING_SENT).visible).toBe(true);
    expect(afterFailure('keepalive', NOTHING_SENT)).toEqual(NOTHING_SENT);
    const hideFailed = afterFailure('hide', shown(1));
    expect(nextWrite('me', hideFailed, null, 100, 1000)?.kind).toBe('hide');
    expect(nextWrite('me', hideFailed, reading(1), 100, 1000)?.kind).toBe('pose');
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

  const sharing = (accepts: () => boolean = () => true) => {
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
        if (!accepts()) throw new Error('the network is away');
        return { accepted: true, seq: body.seq };
      }),
      release: vi.fn(async () => undefined),
    };
    return { writes, kinds, api };
  };

  it('keeps one lease and one entity id through a loss', async () => {
    const { writes, kinds, api } = sharing();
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

  it('hides the entity when the position is lost after a write failed', async () => {
    let online = true;
    const { writes, kinds, api } = sharing(() => online);
    let now: LiveReading | null = reading(1, 'tracking');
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
    expect(kinds).toEqual(['pose']);
    online = false;
    await vi.advanceTimersByTimeAsync(1000);
    expect(writes.length).toBeGreaterThan(1);
    expect(kinds).toEqual(['pose']);
    now = null;
    online = true;
    await vi.advanceTimersByTimeAsync(TICK_MS);
    expect(kinds).toEqual(['pose', 'hide']);
    expect(writes.at(-1)).toMatchObject({ poses: [], hide: ['phone-0001'] });
    await vi.advanceTimersByTimeAsync(TICK_MS);
    expect(kinds).toEqual(['pose', 'hide']);
    stop();
  });
});
