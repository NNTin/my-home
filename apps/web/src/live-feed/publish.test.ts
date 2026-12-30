import type { LivePublish } from '@my-home/shared/live';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LiveApi } from '../api/live';
import { applyLiveMessage, liveFeed } from './feed';
import { createScope } from '../scope/scope';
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

  it('writes again when a cat gets its name or loses it, and sends the name with every pose', () => {
    const named = { ...reading(1), actorId: 'chili' };
    const first = nextWrite('me', shown(1), named, 0, 1000);
    expect(first?.body).toEqual({
      poses: [{ entityId: 'me', pose: reading(1).pose, actorId: 'chili' }],
    });
    if (!first) throw new Error('the name is written');
    expect(nextWrite('me', first.sent, { ...named }, 100, 1000)).toBeNull();
    expect(nextWrite('me', first.sent, reading(1), 100, 1000)?.body.poses).toEqual([
      { entityId: 'me', pose: reading(1).pose },
    ]);
  });

  it('writes again when only the phone’s height, pitch or roll changed', () => {
    const held = (device: { height: number; pitch: number; roll: number }): LiveReading => ({
      pose: { ...reading(1).pose, device },
    });
    const level = { height: 1.3, pitch: 0, roll: 0 };
    const first = nextWrite('me', NOTHING_SENT, held(level), 0, 1000);
    if (!first) throw new Error('the first reading is written');
    expect(first.body).toEqual({ poses: [{ entityId: 'me', pose: held(level).pose }] });
    expect(nextWrite('me', first.sent, held({ ...level }), 100, 1000)).toBeNull();
    for (const changed of [{ height: 1.4 }, { pitch: 0.2 }, { roll: -0.2 }])
      expect(nextWrite('me', first.sent, held({ ...level, ...changed }), 100, 1000)?.kind).toBe(
        'pose',
      );
    expect(nextWrite('me', first.sent, reading(1), 100, 1000)?.kind).toBe('pose');
    expect(nextWrite('me', shown(1), held(level), 100, 1000)?.kind).toBe('pose');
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
        return { outcome: 'accepted' as const, accepted: true as const, seq: body.seq };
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
    expect(writes).toEqual([]);
    now = reading(1.5, 'tracking');
    await vi.advanceTimersByTimeAsync(TICK_MS);
    expect(kinds).toEqual(['pose', 'pose']);
    online = false;
    await vi.advanceTimersByTimeAsync(1000);
    expect(writes.length).toBeGreaterThan(1);
    expect(kinds).toEqual(['pose', 'pose']);
    now = null;
    online = true;
    await vi.advanceTimersByTimeAsync(TICK_MS);
    expect(kinds).toEqual(['pose', 'pose', 'hide']);
    expect(writes.at(-1)).toMatchObject({ poses: [], hide: ['phone-0001'] });
    await vi.advanceTimersByTimeAsync(TICK_MS);
    expect(kinds).toEqual(['pose', 'pose', 'hide']);
    stop();
  });

  it('takes the pose along in its lease, so a viewer sees it after one request', async () => {
    const { writes, api } = sharing();
    const stop = startSharing(
      { homeId: 'home', source: 'walk', read: () => reading(1), onState: () => {} },
      api,
    );
    await vi.advanceTimersByTimeAsync(TICK_MS);
    expect(api.lease).toHaveBeenCalledWith('home', {
      entities: [{ category: 'person', source: 'walk', pose: reading(1).pose }],
    });
    expect(writes).toEqual([]);
    stop();
  });

  it('never shows its own entity, which the stream may send before the lease replies', async () => {
    const { api } = sharing();
    const seen: string[][] = [];
    api.lease = vi.fn(async () => {
      applyLiveMessage({
        type: 'pose',
        entity: {
          entityId: 'phone-0042',
          category: 'person',
          source: 'walk',
          pose: reading(1).pose,
          updatedAt: '2026-12-29T10:00:00.000Z',
        },
      });
      seen.push(liveFeed.remote().map(({ entityId }) => entityId));
      return {
        leaseId: 'lease-0001',
        secret: 'secret-secret-secret-secret',
        entityIds: ['phone-0042'],
        keepaliveMs: 1000,
        expiryMs: 5000,
        updatesPerSecond: 10,
      };
    });
    const stop = startSharing(
      { homeId: 'home', source: 'walk', read: () => reading(1), onState: () => {} },
      api,
    );
    await vi.advanceTimersByTimeAsync(TICK_MS);
    expect(seen).toEqual([[]]);
    expect(liveFeed.remote()).toEqual([]);
    stop();
  });

  it('takes a new lease with its pose, without a write first, once its lease must have expired', async () => {
    let online = true;
    const { writes, api } = sharing(() => online);
    let now: LiveReading = reading(1);
    const stop = startSharing(
      { homeId: 'home', source: 'walk', read: () => now, onState: () => {} },
      api,
    );
    await vi.advanceTimersByTimeAsync(TICK_MS);
    online = false;
    now = reading(2);
    await vi.advanceTimersByTimeAsync(4800);
    const failed = writes.length;
    expect(failed).toBeGreaterThan(1);
    expect(api.lease).toHaveBeenCalledTimes(1);
    online = true;
    await vi.advanceTimersByTimeAsync(TICK_MS * 2);
    expect(api.lease).toHaveBeenCalledTimes(2);
    expect(api.lease).toHaveBeenLastCalledWith('home', {
      entities: [{ category: 'person', source: 'walk', pose: reading(2).pose }],
    });
    expect(writes.length).toBe(failed);
    expect(api.release).toHaveBeenCalledTimes(1);
    expect(api.release).toHaveBeenCalledWith(
      'home',
      expect.objectContaining({ leaseId: 'lease-0001' }),
    );
    stop();
  });

  it('never writes on a lease the api has already let expire, wherever the network comes back', async () => {
    const LATENCY = 150;
    const network = createScope();
    const travel = () => network.sleep(LATENCY);
    for (let cut = 4500; cut <= 5600; cut += 50) {
      let online = true;
      let expiresAt = 0;
      const expired: number[] = [];
      const lease = {
        leaseId: 'lease-0001',
        secret: 'secret-secret-secret-secret',
        entityIds: ['phone-0001'],
        keepaliveMs: 1000,
        expiryMs: 5000,
        updatesPerSecond: 10,
      };
      const api: LiveApi = {
        lease: vi.fn(async () => {
          if (!online) throw new TypeError('Failed to fetch');
          await travel();
          expiresAt = Date.now() + 5000;
          await travel();
          return lease;
        }),
        publish: vi.fn(async (_home: string, _lease: unknown, body: LivePublish) => {
          if (!online) throw new TypeError('Failed to fetch');
          await travel();
          if (Date.now() >= expiresAt) {
            expired.push(cut);
            await travel();
            return {
              outcome: 'expired' as const,
              accepted: false as const,
              seq: -1 as const,
              expired: true as const,
            };
          }
          expiresAt = Date.now() + 5000;
          await travel();
          return { outcome: 'accepted' as const, accepted: true as const, seq: body.seq };
        }),
        release: vi.fn(async () => undefined),
      };
      let now = reading(1);
      const stop = startSharing(
        { homeId: 'home', source: 'walk', read: () => now, onState: () => {} },
        api,
      );
      await vi.advanceTimersByTimeAsync(1000);
      now = reading(2);
      await vi.advanceTimersByTimeAsync(TICK_MS + 2 * LATENCY);
      online = false;
      await vi.advanceTimersByTimeAsync(cut);
      online = true;
      now = reading(3);
      await vi.advanceTimersByTimeAsync(2000);
      stop();
      expect(expired).toEqual([]);
    }
    network.end();
  });

  it('asks for a lease again at the next tick when the network was away, and later when refused', async () => {
    const { api } = sharing();
    let away = true;
    api.lease = vi.fn(async () => {
      if (away) throw new TypeError('Failed to fetch');
      return {
        leaseId: 'lease-0002',
        secret: 'secret-secret-secret-secret',
        entityIds: ['phone-0002'],
        keepaliveMs: 1000,
        expiryMs: 5000,
        updatesPerSecond: 10,
      };
    });
    const states: string[] = [];
    const stop = startSharing(
      { homeId: 'home', source: 'walk', read: () => reading(1), onState: (s) => states.push(s) },
      api,
    );
    await vi.advanceTimersByTimeAsync(TICK_MS * 3);
    expect((api.lease as ReturnType<typeof vi.fn>).mock.calls.length).toBeGreaterThan(1);
    away = false;
    await vi.advanceTimersByTimeAsync(TICK_MS);
    expect(states.at(-1)).toBe('sharing');
    stop();
  });

  it('publishes its state on the page, so a check can tell a page that never leased', async () => {
    const { api } = sharing();
    let answer: (() => void) | undefined;
    const lease = api.lease;
    api.lease = vi.fn(async (...args: Parameters<LiveApi['lease']>) => {
      await new Promise<void>((resolve) => (answer = resolve));
      return lease(...args);
    });
    const shared = () => document.documentElement.getAttribute('data-app-share');
    const stop = startSharing(
      { homeId: 'home', source: 'walk', read: () => reading(1), onState: () => {} },
      api,
    );
    expect(shared()).toBe('starting');
    answer?.();
    await vi.advanceTimersByTimeAsync(0);
    expect(shared()).toBe('sharing');
    stop();
    expect(shared()).toBeNull();
  });
});
