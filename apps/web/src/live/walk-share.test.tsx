import type { LivePublish } from '@my-home/shared/live';
import { render } from '@testing-library/react';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LiveApi } from '../api/live';
import { endWalkSharing } from '../live-feed/sharing-ending';
import { WalkShare } from './live-share';

const { api, released } = vi.hoisted(() => {
  const released: string[] = [];
  const api: LiveApi = {
    lease: vi.fn(async () => ({
      secret: 'secret-secret-secret-secret',
      keepaliveMs: 1000,
      expiryMs: 5000,
      updatesPerSecond: 10,
      leaseId: 'lease-0001',
      entityIds: ['walker-0001'],
    })),
    publish: vi.fn(async (_home: string, _lease: unknown, body: LivePublish) => ({
      outcome: 'accepted' as const,
      accepted: true as const,
      seq: body.seq,
    })),
    release: vi.fn(async (_home: string, lease: { leaseId: string }) => {
      released.push(lease.leaseId);
      return undefined;
    }),
  };
  return { api, released };
});

vi.mock('../api/live', async (original) => ({
  ...(await original<typeof import('../api/live')>()),
  liveApi: api,
}));

const figureRef = { current: { x: 1, y: 0, z: 2, yaw: 0, levelId: 'souterrain' } };

async function walking() {
  const view = render(<WalkShare homeId="home" figureRef={figureRef} />);
  await act(() => vi.advanceTimersByTimeAsync(0));
  expect(api.lease).toHaveBeenCalledTimes(1);
  return view;
}

beforeEach(() => {
  vi.useFakeTimers();
  released.length = 0;
  vi.clearAllMocks();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('leaving Walk ends its share', () => {
  it('releases the lease at once, before React renders the next view, and only once', async () => {
    const { unmount } = await walking();
    endWalkSharing();
    expect(api.release).toHaveBeenCalledTimes(1);
    expect(released).toEqual(['lease-0001']);
    unmount();
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(api.release).toHaveBeenCalledTimes(1);
  });

  it('still releases when Walk ends another way, by unmounting', async () => {
    const { unmount } = await walking();
    unmount();
    expect(released).toEqual(['lease-0001']);
    endWalkSharing();
    expect(api.release).toHaveBeenCalledTimes(1);
  });
});
