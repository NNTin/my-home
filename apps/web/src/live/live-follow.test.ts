import type { LiveEntity, LiveMessage } from '@my-home/shared/live';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { followLiveFeed, type LiveSource } from '../live/live-follow';
import { liveFeed } from '../live-feed/feed';

class FakeSource extends EventTarget implements LiveSource {
  readyState = 1;
  closed = false;
  constructor(readonly url: string) {
    super();
  }
  close() {
    this.closed = true;
    this.readyState = 2;
  }
  say(message: LiveMessage | string) {
    const data = typeof message === 'string' ? message : JSON.stringify(message);
    this.dispatchEvent(new MessageEvent('message', { data }));
  }
  fail(readyState: number) {
    this.readyState = readyState;
    this.dispatchEvent(new Event('error'));
  }
}

const entity = (entityId: string, x = 0): LiveEntity => ({
  entityId,
  category: 'person',
  source: 'walk',
  pose: { position: { x, y: 0, z: 0 }, yaw: 0, levelId: 'ground' },
  updatedAt: '2026-12-09T10:00:00.000Z',
});

function follow() {
  const sources: FakeSource[] = [];
  const stop = followLiveFeed('home', (url) => {
    const source = new FakeSource(url);
    sources.push(source);
    return source;
  });
  const latest = () => {
    const source = sources.at(-1);
    if (!source) throw new Error('no stream was opened');
    return source;
  };
  return { sources, stop, latest };
}

const ids = () => liveFeed.remote().map(({ entityId }) => entityId);

afterEach(() => {
  vi.useRealTimers();
});

describe('the live feed a viewer follows', () => {
  it('follows the stream of the home: snapshot, poses, gone', () => {
    const { latest, stop } = follow();
    expect(latest().url).toBe('/api/homes/home/live/stream');
    latest().say({ type: 'snapshot', entities: [entity('walker-aaaa'), entity('walker-bbbb')] });
    expect(ids()).toEqual(['walker-aaaa', 'walker-bbbb']);
    latest().say({ type: 'pose', entity: entity('walker-aaaa', 2) });
    expect(liveFeed.remote()[0]?.pose.position.x).toBe(2);
    latest().say({ type: 'gone', entityId: 'walker-bbbb', reason: 'expired' });
    expect(ids()).toEqual(['walker-aaaa']);
    latest().say({ type: 'snapshot', entities: [entity('walker-cccc')] });
    expect(ids()).toEqual(['walker-cccc']);
    stop();
    expect(latest().closed).toBe(true);
    expect(ids()).toEqual([]);
  });

  it('hides the entity this page publishes', () => {
    const { latest, stop } = follow();
    liveFeed.markOwn('mine-0000001');
    latest().say({ type: 'snapshot', entities: [entity('mine-0000001'), entity('them-0000001')] });
    expect(ids()).toEqual(['them-0000001']);
    latest().say({ type: 'pose', entity: entity('mine-0000001', 3) });
    expect(ids()).toEqual(['them-0000001']);
    stop();
  });

  it('clears the markers when the stream is lost and rebuilds from the next snapshot', () => {
    const { latest, sources, stop } = follow();
    latest().say({ type: 'snapshot', entities: [entity('walker-aaaa')] });
    latest().fail(0);
    expect(ids()).toEqual([]);
    expect(sources).toHaveLength(1);
    latest().say({ type: 'snapshot', entities: [entity('walker-aaaa', 1)] });
    expect(liveFeed.remote()[0]?.pose.position.x).toBe(1);
    stop();
  });

  it('opens a new stream after one that was closed, later each time', () => {
    vi.useFakeTimers();
    const { latest, sources, stop } = follow();
    latest().fail(2);
    expect(sources).toHaveLength(1);
    vi.advanceTimersByTime(5000);
    expect(sources).toHaveLength(2);
    latest().fail(2);
    vi.advanceTimersByTime(5000);
    expect(sources).toHaveLength(2);
    vi.advanceTimersByTime(5000);
    expect(sources).toHaveLength(3);
    stop();
    vi.advanceTimersByTime(60_000);
    expect(sources).toHaveLength(3);
  });

  it('ignores a message that is not the contract', () => {
    const { latest, stop } = follow();
    latest().say({ type: 'snapshot', entities: [entity('walker-aaaa')] });
    latest().say('not json');
    latest().say(JSON.stringify({ type: 'pose', entity: { entityId: 'x' } }));
    expect(ids()).toEqual(['walker-aaaa']);
    stop();
  });
});
