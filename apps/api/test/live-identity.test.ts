import { HomeId } from '@my-home/shared';
import { LIVE_LAST_KNOWN, LIVE_LIFECYCLE, type LiveMessage } from '@my-home/shared/live';
import { describe, expect, it } from 'vitest';
import { HttpProblem } from '../src/core/errors';
import { liveFeed } from '../src/live/feed';
import { manualClock } from './live-clock';

const A = HomeId.parse('home-a');
const B = HomeId.parse('home-b');
const at = (x: number) => ({ position: { x, y: 0, z: 0 }, levelId: 'souterrain' });
const pet = { category: 'pet' as const, source: 'camera-track' as const };
const person = { category: 'person' as const, source: 'walk' as const };
const FAR = 500;
type State = 'tracking' | 'limited';

function setUp() {
  const clock = manualClock();
  const feed = liveFeed(clock);
  const heard: LiveMessage[] = [];
  feed.watch(A, (message) => heard.push(message));
  const source = (owner: string, entities: (typeof pet | typeof person)[] = [pet], home = A) => {
    const made = feed.lease(home, owner, { entities });
    const caller = { owner, secret: made.secret };
    let seq = 0;
    const write = (poses: LivePoses, hide: string[] = []) => {
      const result = feed.publish(home, made.leaseId, caller, { seq: seq++, poses, hide });
      clock.advance(1000 / LIVE_LIFECYCLE.updatesPerSecond);
      return result;
    };
    const entityId = (slot: number) => made.entityIds[slot] ?? '';
    const sees = (x: number, actorId?: string, slot = 0, state: State = 'tracking') =>
      write([
        {
          entityId: entityId(slot),
          pose: at(x),
          quality: { state },
          ...(actorId !== undefined && { actorId }),
        },
      ]);
    return {
      id: entityId(0),
      ids: made.entityIds,
      sees,
      loses: (slot = 0) => write([], [entityId(slot)]),
      ends: () => feed.remove(home, made.leaseId, caller),
    };
  };
  const shown = () =>
    feed.snapshot(A).map(({ entityId, actorId, pose, quality }) => ({
      id: entityId,
      cat: actorId,
      x: pose.position.x,
      state: quality?.state,
    }));
  const gone = () => heard.flatMap((m) => (m.type === 'gone' ? [`${m.entityId} ${m.reason}`] : []));
  return { clock, feed, heard, source, shown, gone };
}
type LivePoses = Parameters<ReturnType<typeof liveFeed>['publish']>[3]['poses'];

describe('a cat its source recognised', () => {
  it('reaches a viewer with the actor it is, and keeps that at its last known place', () => {
    const { heard, source, shown } = setUp();
    const phone = source('alice');
    phone.sees(3, 'chili');
    expect(heard.at(-1)).toMatchObject({ type: 'pose', entity: { actorId: 'chili' } });
    phone.ends();
    expect(shown()).toEqual([{ id: phone.id, cat: 'chili', x: 3, state: 'last-known' }]);
  });

  it('comes with its first place in a lease too', () => {
    const { feed, shown } = setUp();
    feed.lease(A, 'alice', { entities: [{ ...pet, pose: at(2), actorId: 'chili' }] });
    expect(shown()).toMatchObject([{ cat: 'chili', x: 2 }]);
  });

  it('is never said of a person: the write is refused and changes nothing', () => {
    const { source, shown } = setUp();
    const phone = source('alice', [person, pet]);
    let refusal: unknown;
    try {
      phone.sees(1, 'chili');
    } catch (error) {
      refusal = error;
    }
    expect(refusal).toBeInstanceOf(HttpProblem);
    expect(refusal).toMatchObject({ statusCode: 400 });
    expect(String(refusal)).toContain(`Entity "${phone.id}" is not a pet`);
    expect(shown()).toEqual([]);
    phone.sees(1);
    phone.sees(2, 'chili', 1);
    expect(shown().map(({ cat }) => cat)).toEqual([undefined, 'chili']);
  });
});

describe('a known cat seen again', () => {
  it('moves its marker from any distance, whichever source sees it', () => {
    const { source, shown, gone } = setUp();
    const phone = source('alice');
    phone.sees(0, 'chili');
    phone.ends();
    const camera = source('camera');
    camera.sees(FAR, 'chili');
    expect(gone()).toEqual([`${phone.id} replaced`]);
    expect(shown()).toEqual([{ id: camera.id, cat: 'chili', x: FAR, state: 'tracking' }]);
  });

  it('leaves the last known place of another cat and of an unknown one beside it alone', () => {
    const { source, shown, gone } = setUp();
    const first = source('alice', [pet, pet]);
    first.sees(0, 'pepper');
    first.sees(FAR, 'chili', 1);
    first.ends();
    const unknown = source('bob');
    unknown.sees(0.1);
    unknown.ends();
    expect(gone()).toEqual([]);
    source('carol').sees(0.1, 'chili');
    expect(gone()).toEqual([`${first.ids[1]} replaced`]);
    expect(shown().map(({ cat }) => cat)).toEqual(['pepper', undefined, 'chili']);
  });

  it('seen for the first time, takes the place of an unknown one it can have been', () => {
    const { source, gone } = setUp();
    const before = source('alice');
    before.sees(0);
    before.ends();
    source('bob').sees(0.5, 'chili');
    expect(gone()).toEqual([`${before.id} replaced`]);
  });

  it('keeps its place while a cat nobody recognised is right there, until that one is recognised', () => {
    const { source, shown, gone } = setUp();
    const before = source('alice');
    before.sees(0, 'chili');
    before.ends();
    const now = source('bob');
    now.sees(0.1);
    expect(gone()).toEqual([]);
    expect(shown()).toHaveLength(2);
    now.sees(0.2, 'chili');
    expect(gone()).toEqual([`${before.id} replaced`]);
    expect(shown()).toEqual([{ id: now.id, cat: 'chili', x: 0.2, state: 'tracking' }]);
  });

  it('has one place per home', () => {
    const { feed, source, shown } = setUp();
    source('alice').sees(0, 'chili');
    source('alice', [pet], B).sees(1, 'chili');
    expect(shown()).toHaveLength(1);
    expect(feed.snapshot(B)).toHaveLength(1);
  });
});

describe('a known cat two sources see at once', () => {
  it('stays the marker of the source that had it, and passes to the other when that one loses it', () => {
    const { heard, source, shown, gone } = setUp();
    const phone = source('alice');
    const camera = source('camera');
    phone.sees(1, 'chili');
    const before = heard.length;
    camera.sees(2, 'chili');
    camera.sees(3, 'chili');
    expect(heard).toHaveLength(before);
    expect(shown()).toEqual([{ id: phone.id, cat: 'chili', x: 1, state: 'tracking' }]);
    phone.loses();
    expect(gone()).toEqual([`${phone.id} replaced`]);
    expect(shown()).toEqual([{ id: camera.id, cat: 'chili', x: 3, state: 'tracking' }]);
    expect(heard.at(-1)).toMatchObject({ type: 'pose', entity: { entityId: camera.id } });
    phone.sees(4, 'chili');
    expect(shown()).toMatchObject([{ id: camera.id }]);
    camera.ends();
    expect(shown()).toEqual([{ id: phone.id, cat: 'chili', x: 4, state: 'tracking' }]);
  });

  it('passes to the source that tracks it when the other is unsure, and does not come back on a tie', () => {
    const { source, shown } = setUp();
    const phone = source('alice');
    const camera = source('camera');
    phone.sees(1, 'chili');
    camera.sees(2, 'chili', 0, 'limited');
    expect(shown()).toMatchObject([{ id: phone.id }]);
    camera.sees(2, 'chili');
    phone.sees(1, 'chili', 0, 'limited');
    expect(shown()).toMatchObject([{ id: camera.id }]);
    phone.sees(1, 'chili');
    expect(shown()).toMatchObject([{ id: camera.id }]);
  });

  it('is gone as a second marker once the second source recognises it', () => {
    const { source, shown, gone } = setUp();
    const camera = source('camera');
    const phone = source('alice');
    camera.sees(2);
    phone.sees(1, 'chili');
    camera.sees(2, 'chili');
    expect(gone()).toEqual([`${camera.id} replaced`]);
    expect(shown()).toMatchObject([{ id: phone.id }]);
  });

  it('that lose it one after the other leave one last known place, the newest', () => {
    const { source, shown } = setUp();
    const phone = source('alice');
    const camera = source('camera');
    phone.sees(1, 'chili');
    camera.sees(2, 'chili');
    phone.loses();
    camera.loses();
    expect(shown()).toEqual([{ id: camera.id, cat: 'chili', x: 2, state: 'last-known' }]);
  });

  it('keeps the marker in place when the source behind loses it first', () => {
    const { heard, source, shown } = setUp();
    const phone = source('alice');
    const camera = source('camera');
    phone.sees(1, 'chili');
    camera.sees(2, 'chili');
    const before = heard.length;
    camera.loses();
    expect(heard).toHaveLength(before);
    expect(shown()).toMatchObject([{ id: phone.id, state: 'tracking' }]);
  });
});

describe('a source that changes its mind', () => {
  it('gives the cat back to the other source that sees it', () => {
    const { source, shown } = setUp();
    const phone = source('alice');
    const camera = source('camera');
    phone.sees(1, 'chili');
    camera.sees(9, 'chili');
    phone.sees(1, 'pepper');
    expect(shown()).toMatchObject([
      { id: phone.id, cat: 'pepper' },
      { id: camera.id, cat: 'chili' },
    ]);
  });

  it('shows its own cat again when the second source takes the name back', () => {
    const { source, shown } = setUp();
    const phone = source('alice');
    const camera = source('camera');
    phone.sees(1, 'chili');
    camera.sees(9, 'chili');
    camera.sees(9);
    expect(shown()).toMatchObject([
      { id: phone.id, cat: 'chili' },
      { id: camera.id, cat: undefined },
    ]);
  });

  it('leaves a known cat where it was last seen when its entity is used for another animal', () => {
    const { source, shown, gone } = setUp();
    const phone = source('alice');
    phone.sees(1, 'chili');
    phone.loses();
    phone.sees(40);
    expect(gone()).toEqual([`${phone.id} replaced`]);
    const [other, chili] = shown();
    expect(other).toEqual({ id: phone.id, cat: undefined, x: 40, state: 'tracking' });
    expect(chili).toMatchObject({ cat: 'chili', x: 1, state: 'last-known' });
    expect(chili?.id).not.toBe(phone.id);
    phone.sees(41, 'chili');
    expect(gone()).toEqual([`${phone.id} replaced`, `${chili?.id} replaced`]);
    expect(shown()).toEqual([{ id: phone.id, cat: 'chili', x: 41, state: 'tracking' }]);
  });
});

describe('an entity used for a cat another source shows', () => {
  it('moves the place it kept to an entity of its own, and leaves viewers no marker under its id', () => {
    const { heard, source, shown, gone } = setUp();
    const phone = source('alice');
    const camera = source('camera');
    phone.sees(1, 'pepper');
    phone.loses();
    camera.sees(2, 'chili');
    phone.sees(3, 'chili');
    expect(gone()).toEqual([`${phone.id} replaced`]);
    expect(shown()).toMatchObject([
      { id: camera.id, cat: 'chili' },
      { cat: 'pepper', x: 1, state: 'last-known' },
    ]);
    expect(heard.at(-1)).toMatchObject({ type: 'pose', entity: { actorId: 'pepper' } });
  });
});

describe('the last known places of known cats', () => {
  it('outlast those of unknown ones when the home has too many', () => {
    const { source, shown } = setUp();
    const leases = ['chili', undefined, undefined].map((cat, n) => {
      const made = source(`first-${n}`);
      made.sees(n * FAR, cat);
      made.ends();
      return made;
    });
    for (let n = 3; n <= LIVE_LAST_KNOWN.perHome; n++) {
      const made = source(`more-${n}`);
      made.sees(n * FAR);
      made.ends();
    }
    const ids = shown().map(({ id }) => id);
    expect(ids).toHaveLength(LIVE_LAST_KNOWN.perHome);
    expect(ids).toContain(leases[0]?.id);
    expect(ids).not.toContain(leases[1]?.id);
    expect(ids).toContain(leases[2]?.id);
  });

  it('can be forgotten, and come back when the cat is seen', () => {
    const { feed, source, shown } = setUp();
    const phone = source('alice');
    phone.sees(1, 'chili');
    expect(feed.forget(A, phone.id)).toBe(false);
    phone.loses();
    expect(feed.forget(A, phone.id)).toBe(true);
    expect(shown()).toEqual([]);
    phone.sees(2, 'chili');
    expect(shown()).toMatchObject([{ id: phone.id, cat: 'chili', x: 2 }]);
  });
});
