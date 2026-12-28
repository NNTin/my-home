import { HomeId } from '@my-home/shared';
import type { LivePublish } from '@my-home/shared/live';
import { describe, expect, it } from 'vitest';
import { HttpProblem } from '../src/core/errors';
import { liveFeed } from '../src/live/feed';
import type { LiveMessage } from '@my-home/shared/live';
import { manualClock } from './live-clock';

const A = HomeId.parse('home-a');
const pose = (x: number) => ({ position: { x, y: 0, z: 0 }, yaw: 0 });
const person = { category: 'person' as const, source: 'walk' as const };

function setUp() {
  const feed = liveFeed(manualClock());
  const heard: LiveMessage[] = [];
  return { feed, heard, watch: () => feed.watch(A, (m) => heard.push(m)) };
}

const refusal = (run: () => unknown) => {
  try {
    run();
  } catch (error) {
    if (error instanceof HttpProblem) return { status: error.statusCode, said: String(error) };
    throw error;
  }
  throw new Error('expected a refusal');
};

describe('an agent on the live feed', () => {
  const agent = { slot: 2, role: 'worker', activity: 'meet', spotId: 'chair:1' } as const;
  const figure = { category: 'agent' as const, source: 'agent-activity' as const };

  it('carries its agent fields with each pose to every viewer', () => {
    const { feed, heard, watch } = setUp();
    watch();
    const made = feed.lease(A, 'alice', { entities: [figure] });
    const [entityId = ''] = made.entityIds;
    const caller = { owner: 'alice', secret: made.secret };
    feed.publish(A, made.leaseId, caller, { seq: 1, poses: [{ entityId, pose: pose(1), agent }] });
    expect(heard.at(-1)).toMatchObject({ type: 'pose', entity: { entityId, agent } });
    const moved = { ...agent, activity: 'idle', spotId: 'sofa:1' } as const;
    feed.publish(A, made.leaseId, caller, { seq: 2, poses: [] });
    feed.publish(A, made.leaseId, caller, {
      seq: 3,
      poses: [{ entityId, pose: pose(2), agent: moved }],
    });
    expect(feed.snapshot(A)).toMatchObject([{ entityId, agent: moved }]);
    const keys = ['agent', 'category', 'entityId', 'pose', 'source', 'updatedAt'];
    expect(Object.keys(feed.snapshot(A)[0] ?? {}).sort()).toEqual(keys);
    const walker = feed.lease(A, 'bob', { entities: [{ ...person, pose: pose(3) }] });
    const shown = feed.snapshot(A).find(({ entityId: id }) => id === walker.entityIds[0]);
    expect(Object.keys(shown ?? {}).sort()).toEqual(keys.filter((key) => key !== 'agent'));
  });

  it('refuses agent fields on another category, and an agent pose without them', () => {
    const { feed } = setUp();
    const made = feed.lease(A, 'alice', { entities: [person, figure] });
    const [walkerId = '', agentId = ''] = made.entityIds;
    const caller = { owner: 'alice', secret: made.secret };
    const write = (poses: LivePublish['poses']) => () =>
      feed.publish(A, made.leaseId, caller, { seq: 1, poses });
    for (const run of [
      write([{ entityId: walkerId, pose: pose(1), agent }]),
      write([{ entityId: agentId, pose: pose(1) }]),
    ]) {
      const { status, said } = refusal(run);
      expect(status).toBe(400);
      expect(said).toContain('carries agent fields if and only if it is an agent');
    }
    expect(feed.snapshot(A)).toEqual([]);
  });
});
