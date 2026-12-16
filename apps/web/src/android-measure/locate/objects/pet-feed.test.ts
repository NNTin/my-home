import type { LivePublish } from '@my-home/shared/live';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LiveApi } from '../../../api/live';
import { NOTHING_SENT, TICK_MS, type LiveReading, type Sent } from '../../../live-feed/publish';
import { nextWrites, startPetFeed } from './pet-feed';
import { PERSON_SLOTS, PET_SLOTS } from './slots';

const at = (x: number): LiveReading => ({
  pose: { position: { x, y: 0, z: 1 }, levelId: 'souterrain' },
  quality: { state: 'tracking', confidence: 0.7 },
});
const shown = (x: number): Sent => ({ reading: at(x), visible: true });
const IDS = ['pet-0001', 'pet-0002', 'pet-0003'];

describe('one write for several animals', () => {
  it('carries every animal that moved, and nothing for one that did not', () => {
    const next = nextWrites(IDS, [shown(1), shown(2)], [at(1), at(2.5), at(4)], 200, 1000);
    expect(next).toMatchObject({ kind: 'pose', entities: 2 });
    expect(next?.body.poses.map(({ entityId }) => entityId)).toEqual(['pet-0002', 'pet-0003']);
    expect(next?.body.hide).toBeUndefined();
    expect(next?.sent).toEqual([shown(1), shown(2.5), shown(4)]);
  });

  it('hides an animal that is lost in the write that moves another', () => {
    const next = nextWrites(IDS, [shown(1), shown(2)], [null, at(3), null], 200, 1000);
    expect(next?.body).toEqual({
      poses: [{ entityId: 'pet-0002', pose: at(3).pose, quality: at(3).quality }],
      hide: ['pet-0001'],
    });
    expect(next?.sent).toEqual([NOTHING_SENT, shown(3), NOTHING_SENT]);
  });

  it('is a hide alone when the last animal is lost, and then only keepalives', () => {
    const hide = nextWrites(IDS, [shown(1)], [null, null, null], 200, 1000);
    expect(hide).toMatchObject({ kind: 'hide', body: { poses: [], hide: ['pet-0001'] } });
    expect(nextWrites(IDS, hide?.sent ?? [], [null, null, null], 200, 1000)).toBeNull();
    expect(nextWrites(IDS, hide?.sent ?? [], [null, null, null], 1000, 1000)).toMatchObject({
      kind: 'keepalive',
      body: { poses: [] },
      entities: 0,
    });
  });
});

describe('the feed of tracked animals', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const feed = (accepts: () => boolean = () => true) => {
    const writes: LivePublish[] = [];
    const kinds: string[] = [];
    const api: LiveApi = {
      lease: vi.fn(async (_home: string, body: { entities: unknown[] }) => ({
        leaseId: 'lease-0001',
        secret: 'secret-secret-secret-secret',
        entityIds: body.entities.map((_, slot) => `pet-000${slot + 1}`),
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

  it('asks for pet markers of the camera, and shows none before an animal is tracked', async () => {
    const { writes, api } = feed();
    const stop = startPetFeed({ homeId: 'home', read: () => [], onState: () => {} }, api);
    await vi.advanceTimersByTimeAsync(TICK_MS * 3);
    expect(api.lease).toHaveBeenCalledWith('home', {
      entities: Array.from({ length: PET_SLOTS }, () => ({
        category: 'pet',
        source: 'camera-track',
      })),
    });
    expect(writes).toEqual([]);
    await vi.advanceTimersByTimeAsync(1000);
    expect(writes).toEqual([{ seq: 1, poses: [] }]);
    stop();
    expect(api.release).toHaveBeenCalledTimes(1);
  });

  it('asks for person markers of the camera for people', async () => {
    const { api } = feed();
    const stop = startPetFeed(
      { homeId: 'home', category: 'person', read: () => [], onState: () => {} },
      api,
    );
    await vi.advanceTimersByTimeAsync(TICK_MS);
    expect(api.lease).toHaveBeenCalledWith('home', {
      entities: Array.from({ length: PERSON_SLOTS }, () => ({
        category: 'person',
        source: 'camera-track',
      })),
    });
    stop();
  });

  it('keeps an animal’s entity id from its first place through a loss to its return', async () => {
    const { writes, kinds, api } = feed();
    let now: (LiveReading | null)[] = [];
    const stop = startPetFeed(
      {
        homeId: 'home',
        read: () => now,
        onState: () => {},
        onWrite: (kind, entities) => kinds.push(`${kind} ${entities}`),
      },
      api,
    );
    await vi.advanceTimersByTimeAsync(TICK_MS);
    now = [at(1), at(5)];
    await vi.advanceTimersByTimeAsync(TICK_MS);
    now = [null, at(5.2)];
    await vi.advanceTimersByTimeAsync(TICK_MS);
    now = [at(2), at(5.2)];
    await vi.advanceTimersByTimeAsync(TICK_MS);
    expect(kinds).toEqual(['pose 2', 'pose 2', 'pose 1']);
    expect(writes[0]?.poses.map(({ entityId }) => entityId)).toEqual(['pet-0001', 'pet-0002']);
    expect(writes[1]).toMatchObject({ hide: ['pet-0001'], poses: [{ entityId: 'pet-0002' }] });
    expect(writes[2]?.poses).toEqual([
      { entityId: 'pet-0001', pose: at(2).pose, quality: at(2).quality },
    ]);
    expect(api.lease).toHaveBeenCalledTimes(1);
    stop();
  });

  it('sends a place again after a write failed, and still hides a lost animal', async () => {
    let online = false;
    const { writes, api } = feed(() => online);
    let now: (LiveReading | null)[] = [at(1)];
    const stop = startPetFeed({ homeId: 'home', read: () => now, onState: () => {} }, api);
    await vi.advanceTimersByTimeAsync(TICK_MS * 2);
    online = true;
    now = [null];
    await vi.advanceTimersByTimeAsync(TICK_MS * 2);
    expect(writes.at(-1)).toEqual({ seq: writes.length, poses: [], hide: ['pet-0001'] });
    stop();
  });
});
