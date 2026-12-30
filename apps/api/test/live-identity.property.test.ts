import { HomeId } from '@my-home/shared';
import { LIVE_LIFECYCLE, type LiveEntity } from '@my-home/shared/live';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { propertyConfig } from '../../../packages/shared/test-fixtures/property';
import { liveFeed } from '../src/live/feed';
import { manualClock } from './live-clock';

const A = HomeId.parse('home-a');
const GAP = 1000 / LIVE_LIFECYCLE.updatesPerSecond;
const SOURCES = 3;
const SLOTS = 2;
const CATS = [undefined, 'chili', 'pepper'];

const step = fc.oneof(
  {
    weight: 6,
    arbitrary: fc.record({
      do: fc.constant('see' as const),
      source: fc.nat(SOURCES - 1),
      slot: fc.nat(SLOTS - 1),
      cat: fc.constantFrom(...CATS),
      x: fc.integer({ min: -3, max: 3 }),
      state: fc.constantFrom('tracking' as const, 'limited' as const),
    }),
  },
  {
    weight: 3,
    arbitrary: fc.record({
      do: fc.constant('lose' as const),
      source: fc.nat(SOURCES - 1),
      slot: fc.nat(SLOTS - 1),
    }),
  },
  {
    weight: 1,
    arbitrary: fc.record({ do: fc.constant('end' as const), source: fc.nat(SOURCES - 1) }),
  },
  {
    weight: 2,
    arbitrary: fc.record({
      do: fc.constant('wait' as const),
      ms: fc.integer({ min: 100, max: 900 }),
    }),
  },
);

describe('known cats on the feed', () => {
  it('have one marker each, never lose their place, and are the same for every viewer', async () => {
    await fc.assert(
      fc.property(fc.array(step, { maxLength: 40 }), (steps) => {
        const clock = manualClock();
        const feed = liveFeed(clock);
        const seen = new Map<string, LiveEntity>();
        feed.watch(A, (message) => {
          if (message.type === 'snapshot') return;
          if (message.type === 'pose') seen.set(message.entity.entityId, message.entity);
          else if (message.type === 'gone') seen.delete(message.entityId);
        });
        const open = (owner: number) => {
          const pet = { category: 'pet' as const, source: 'camera-track' as const };
          const made = feed.lease(A, String(owner), { entities: [pet, pet] });
          return { made, seq: 0, says: new Map<number, string | undefined>() };
        };
        const sources = Array.from({ length: SOURCES }, (_, owner) => open(owner));
        const known = new Set<string>();
        const called = (cat: string) =>
          sources.some(({ says }) => [...says.values()].includes(cat));
        for (const one of steps) {
          const index = 'source' in one ? one.source : 0;
          const source = sources[index];
          if (!source) throw new Error('no source');
          const { made, says } = source;
          const caller = { owner: String(index), secret: made.secret };
          const entityId = made.entityIds['slot' in one ? one.slot : 0] ?? '';
          const write = (body: { hide: string[] } | { cat: string | undefined; x: number }) =>
            feed.publish(A, made.leaseId, caller, {
              seq: source.seq++,
              poses:
                'cat' in body
                  ? [
                      {
                        entityId,
                        pose: { position: { x: body.x, y: 0, z: 0 } },
                        quality: { state: one.do === 'see' ? one.state : 'tracking' },
                        ...(body.cat !== undefined && { actorId: body.cat }),
                      },
                    ]
                  : [],
              ...('hide' in body && { hide: body.hide }),
            });
          if (one.do === 'see') {
            const before = says.get(one.slot);
            says.set(one.slot, one.cat);
            write(one);
            if (before !== undefined && before !== one.cat && !called(before)) known.delete(before);
            if (one.cat !== undefined) known.add(one.cat);
          }
          if (one.do === 'lose') {
            write({ hide: [entityId] });
            says.delete(one.slot);
          }
          if (one.do === 'end') {
            feed.remove(A, made.leaseId, caller);
            sources[index] = open(index);
          }
          clock.advance(one.do === 'wait' ? one.ms : GAP);
          for (const [owner, other] of sources.entries())
            feed.publish(
              A,
              other.made.leaseId,
              { owner: String(owner), secret: other.made.secret },
              { seq: other.seq++, poses: [] },
            );
          const now = feed.snapshot(A);
          const cats = now.flatMap(({ actorId }) => actorId ?? []);
          expect(new Set(cats).size).toBe(cats.length);
          expect(new Set(cats)).toEqual(known);
          for (const { actorId, quality } of now)
            if (actorId !== undefined)
              expect(quality?.state !== 'last-known').toBe(called(actorId));
          expect(new Map(now.map((entity) => [entity.entityId, entity]))).toEqual(seen);
        }
      }),
      propertyConfig(),
    );
  });
});
