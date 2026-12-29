import type { LiveEntity } from '@my-home/shared/live';
import { beforeEach, describe, expect, it } from 'vitest';
import { applyLiveMessage, liveFeed } from './feed';

const entity = (entityId: string, category: LiveEntity['category'] = 'agent'): LiveEntity => ({
  entityId,
  category,
  source: category === 'agent' ? 'synthetic' : 'walk',
  pose: { position: { x: 1, y: 0, z: 2 }, levelId: 'ground-floor' },
  ...(category === 'agent' && {
    agent: { slot: 1, role: 'worker', activity: 'code', spotId: 'desk:1' } as const,
  }),
  updatedAt: '2026-12-28T10:00:00.000Z',
});

describe('the agents that left', () => {
  beforeEach(() => applyLiveMessage({ type: 'snapshot', entities: [] }));

  it('keeps a gone agent, with its last pose, until it is posed again', () => {
    applyLiveMessage({ type: 'snapshot', entities: [entity('a-1'), entity('w-1', 'person')] });
    applyLiveMessage({ type: 'gone', entityId: 'a-1', reason: 'removed' });
    applyLiveMessage({ type: 'gone', entityId: 'w-1', reason: 'expired' });
    expect(liveFeed.remote()).toEqual([]);
    expect(liveFeed.departed().map(({ entityId }) => entityId)).toEqual(['a-1']);
    applyLiveMessage({ type: 'pose', entity: entity('a-1') });
    expect(liveFeed.departed()).toEqual([]);
  });

  it('forgets them on a snapshot and when the stream is lost', () => {
    applyLiveMessage({ type: 'snapshot', entities: [entity('a-1'), entity('a-2')] });
    applyLiveMessage({ type: 'gone', entityId: 'a-1', reason: 'expired' });
    applyLiveMessage({ type: 'snapshot', entities: [entity('a-2')] });
    expect(liveFeed.departed()).toEqual([]);
    applyLiveMessage({ type: 'gone', entityId: 'a-2', reason: 'removed' });
    liveFeed.clear();
    expect(liveFeed.departed()).toEqual([]);
  });

  it('keeps at most 32', () => {
    for (let n = 0; n < 40; n++) {
      applyLiveMessage({ type: 'pose', entity: entity(`a-${n}`) });
      applyLiveMessage({ type: 'gone', entityId: `a-${n}`, reason: 'removed' });
    }
    const left = liveFeed.departed();
    expect(left).toHaveLength(32);
    expect(left[0]?.entityId).toBe('a-8');
  });
});

describe('a viewer whose own lease is in flight', () => {
  beforeEach(() => applyLiveMessage({ type: 'snapshot', entities: [entity('a-1')] }));
  const shown = () => liveFeed.remote().map(({ entityId }) => entityId);

  it('never shows itself when the stream sends its own pose before the lease replies', () => {
    const claimed = liveFeed.leasing();
    applyLiveMessage({ type: 'pose', entity: entity('mine-1', 'person') });
    expect(shown()).toEqual(['a-1']);
    claimed(['mine-1']);
    expect(shown()).toEqual(['a-1']);
  });

  it('holds back only who arrived meanwhile, and shows them once the lease names its own', () => {
    const claimed = liveFeed.leasing();
    applyLiveMessage({ type: 'pose', entity: entity('a-1') });
    applyLiveMessage({
      type: 'snapshot',
      entities: [entity('a-1'), entity('mine-2', 'person'), entity('w-2', 'person')],
    });
    expect(shown()).toEqual(['a-1']);
    claimed(['mine-2']);
    expect(shown()).toEqual(['a-1', 'w-2']);
  });

  it('shows who arrived meanwhile when the lease failed', () => {
    const claimed = liveFeed.leasing();
    applyLiveMessage({ type: 'pose', entity: entity('w-3', 'person') });
    claimed();
    claimed(['w-3']);
    expect(shown()).toEqual(['a-1', 'w-3']);
  });
});
