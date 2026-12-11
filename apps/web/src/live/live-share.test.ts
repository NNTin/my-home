import type { LivePose, LivePublish } from '@my-home/shared/live';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiRequestError } from '../api';
import type { LiveApi } from '../api/live';
import { applyLiveMessage, liveFeed } from '../live-feed/feed';
import { startSharing, TICK_MS, type ShareState } from './live-share';

const LEASE = {
  secret: 'secret-secret-secret-secret',
  keepaliveMs: 1000,
  expiryMs: 5000,
  updatesPerSecond: 10,
};

function fakeApi() {
  let leases = 0;
  const writes: LivePublish[] = [];
  const released: string[] = [];
  const failing = { publish: undefined as ApiRequestError | undefined, expired: false };
  const api: LiveApi = {
    lease: vi.fn(async () => {
      leases++;
      return { ...LEASE, leaseId: `lease-000${leases}`, entityIds: [`walker-000${leases}`] };
    }),
    publish: vi.fn(async (_home: string, _lease: unknown, body: LivePublish) => {
      if (failing.publish) throw failing.publish;
      if (failing.expired)
        return {
          outcome: 'expired' as const,
          accepted: false as const,
          seq: -1 as const,
          expired: true as const,
        };
      writes.push(body);
      return { outcome: 'accepted' as const, accepted: true as const, seq: body.seq };
    }),
    release: vi.fn(async (_home: string, lease: { leaseId: string }) => {
      released.push(lease.leaseId);
      return undefined;
    }),
  };
  return { api, writes, released, failing, leases: () => leases };
}

const at = (x: number, yaw = 0): LivePose => ({
  position: { x, y: 0, z: 0 },
  yaw,
  levelId: 'ground',
});

async function share(api: LiveApi) {
  let pose = at(0);
  const states: ShareState[] = [];
  const stop = startSharing(
    { homeId: 'home', source: 'walk', read: () => pose, onState: (s) => states.push(s) },
    api,
  );
  await vi.advanceTimersByTimeAsync(0);
  return {
    stop,
    states,
    move: (next: LivePose) => {
      pose = next;
    },
    tick: (times = 1) => vi.advanceTimersByTimeAsync(TICK_MS * times),
  };
}

const gone = new ApiRequestError('gone', 404, { kind: 'gone', message: 'gone' });
const offline = new ApiRequestError('offline', 502, undefined);

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('sharing the walk position', () => {
  it('takes a lease with its pose in it, hides its own entity and writes the pose no more', async () => {
    const { api, writes } = fakeApi();
    const sharing = await share(api);
    expect(api.lease).toHaveBeenCalledWith('home', {
      entities: [{ category: 'person', source: 'walk', pose: at(0) }],
    });
    expect(sharing.states).toEqual(['starting', 'sharing']);
    await sharing.tick();
    expect(writes).toEqual([]);
    applyLiveMessage({
      type: 'snapshot',
      entities: [
        {
          entityId: 'walker-0001',
          category: 'person',
          source: 'walk',
          pose: at(0),
          updatedAt: '2026-12-09T10:00:00.000Z',
        },
      ],
    });
    expect(liveFeed.remote()).toEqual([]);
    sharing.stop();
  });

  it('publishes each change at most every tick while moving, then only a keepalive a second', async () => {
    const { api, writes } = fakeApi();
    const sharing = await share(api);
    await sharing.tick();
    sharing.move(at(0.1));
    await sharing.tick();
    sharing.move(at(0.2, 0.5));
    await sharing.tick();
    expect(writes.map((w) => w.poses[0]?.pose)).toEqual([at(0.1), at(0.2, 0.5)]);
    await sharing.tick(9);
    expect(writes).toHaveLength(2);
    await sharing.tick();
    expect(writes.at(-1)).toEqual({ seq: 3, poses: [] });
    await sharing.tick(10);
    expect(writes.at(-1)).toEqual({ seq: 4, poses: [] });
    sharing.stop();
  });

  it('deletes the entity at once when sharing stops, and writes no more', async () => {
    const { api, writes, released } = fakeApi();
    const sharing = await share(api);
    await sharing.tick();
    sharing.stop();
    expect(released).toEqual(['lease-0001']);
    await sharing.tick(20);
    expect(writes).toHaveLength(0);
  });

  it('releases a lease that arrives after sharing stopped', async () => {
    const { api, released } = fakeApi();
    const stop = startSharing(
      { homeId: 'home', source: 'walk', read: () => at(0), onState: () => {} },
      api,
    );
    stop();
    await vi.advanceTimersByTimeAsync(0);
    expect(released).toEqual(['lease-0001']);
  });

  it('takes a new lease when the old one expired, and sends the current pose', async () => {
    const { api, writes, failing, leases } = fakeApi();
    const sharing = await share(api);
    await sharing.tick();
    failing.publish = gone;
    sharing.move(at(1));
    await sharing.tick();
    failing.publish = undefined;
    expect(leases()).toBe(2);
    expect(api.lease).toHaveBeenLastCalledWith('home', {
      entities: [{ category: 'person', source: 'walk', pose: at(1) }],
    });
    await sharing.tick();
    expect(writes).toEqual([]);
    sharing.stop();
  });

  it('takes a new lease at once when the api says the old one expired, without an error', async () => {
    const { api, writes, failing, leases } = fakeApi();
    const sharing = await share(api);
    await sharing.tick();
    failing.expired = true;
    sharing.move(at(2));
    await sharing.tick();
    failing.expired = false;
    expect(leases()).toBe(2);
    expect(api.lease).toHaveBeenLastCalledWith('home', {
      entities: [{ category: 'person', source: 'walk', pose: at(2) }],
    });
    await sharing.tick();
    expect(writes).toEqual([]);
    expect(sharing.states).not.toContain('unavailable');
    sharing.stop();
  });

  it('says it is unavailable while writes fail, and sends the current pose when they work again', async () => {
    const { api, writes, failing } = fakeApi();
    const sharing = await share(api);
    await sharing.tick();
    failing.publish = offline;
    sharing.move(at(0.5));
    await sharing.tick(3);
    expect(sharing.states.at(-1)).toBe('unavailable');
    failing.publish = undefined;
    await sharing.tick();
    expect(writes.at(-1)?.poses).toEqual([{ entityId: 'walker-0001', pose: at(0.5) }]);
    expect(sharing.states.at(-1)).toBe('sharing');
    sharing.stop();
  });

  it('keeps walking possible when no lease can be taken, and tries again', async () => {
    const { api } = fakeApi();
    vi.mocked(api.lease).mockRejectedValueOnce(offline);
    const sharing = await share(api);
    expect(sharing.states).toEqual(['starting', 'unavailable']);
    await vi.advanceTimersByTimeAsync(5000);
    expect(sharing.states.at(-1)).toBe('sharing');
    sharing.stop();
  });
});
