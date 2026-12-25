import { describe, expect, it } from 'vitest';
import type { Actor } from '../../actors/actor';
import { box, DOORWAY, twoRooms } from '../../test/navWorld';
import { createEngine, IDLE_MS, KEEP_APART, MAX_TRIP, PAUSE_MS, type Engine } from './engine';
import {
  paceFor,
  RUN_AFTER_SECONDS,
  RUN_SPEED,
  turnBetween,
  WALK_SPEED,
  yawTowards,
  type Posed,
} from './walker';
import { buildNav, nearestNode, type Nav } from './nav';

const nav = buildNav(twoRooms());
const SEAT = 0.45;
const cat = (id: string, x: number, z: number): Actor => ({
  id,
  name: id,
  model: 'cat.chili',
  rest: { levelId: 'low', x, z, yaw: 0, state: 'sit' },
});
const at = (n: Nav, x: number, z: number, y = 0) => {
  const found = nearestNode(n, [x, z], y, 0.3);
  if (found === undefined) throw new Error(`no node at ${x}, ${z}, ${y}`);
  return found;
};

function seeded(seed: number) {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

function start(actors: Actor[], rng = seeded(7)) {
  const engine = createEngine({ rng, floorOf: () => 0 });
  engine.setActors(actors);
  engine.setNav(nav);
  engine.tick(0);
  return engine;
}

function run(
  engine: Engine,
  from: number,
  to: number,
  each?: (poses: Posed[], now: number) => void,
) {
  let poses: Posed[] = [];
  for (let now = from; now <= to; now += 50) {
    poses = engine.tick(now);
    each?.(poses, now);
  }
  return poses;
}

describe('a cat that is ordered somewhere', () => {
  it('rests exactly where the home says, before and after the navigation is there', () => {
    const engine = start([cat('chili', 1.02, 0.53)]);
    const [pose] = run(engine, 50, 5000);
    expect(pose).toMatchObject({
      id: 'chili',
      state: 'sit',
      moving: false,
      speed: 0,
      levelId: 'low',
    });
    expect([pose?.x, pose?.y, pose?.z]).toEqual([1.02, 0, 0.53]);
    const early = createEngine({ rng: seeded(1), floorOf: () => 0 });
    early.setActors([cat('chili', 1.02, 0.53)]);
    const [before] = early.tick(0);
    early.setNav(nav);
    const [after] = early.tick(50);
    expect(after).toEqual(before);
  });

  it.each([60, 30, 10, 5])('starts from rest and measures the ground covered at %i fps', (fps) => {
    const engine = start([cat('chili', 1, 0.5)]);
    const [first] = engine.tick(12_000, [
      { id: 'chili', command: { kind: 'goto', node: at(nav, 3, 0.5) } },
    ]);
    expect(first).toMatchObject({ x: 1, z: 0.5, progress: 1, distance: 0, moving: true });
    const [rising] = engine.tick(12_200);
    expect(rising?.progress).toBeGreaterThan(0);
    expect(rising?.progress).toBeLessThan(1);
    expect(rising?.distance).toBe(0);
    let turning = false;
    let walking = false;
    for (let i = 1; i <= fps * 2; i++) {
      const pose = engine.tick(12_200 + (i * 1000) / fps)[0];
      if (pose?.state !== 'walk') continue;
      if (pose.speed === 0) turning = true;
      else walking = true;
      expect(pose.distance).toBeCloseTo(Math.hypot(pose.x - 1, pose.z - 0.5), 6);
    }
    expect(turning && walking).toBe(true);
  });

  it('reverses a half-finished rest transition when ordered out again', () => {
    const engine = start([cat('chili', 1, 0.5)]);
    engine.order('chili', { kind: 'goto', node: at(nav, 3, 0.5) });
    let now = 0;
    while (now < 10_000 && engine.tick(now)[0]?.state !== 'idle') now += 20;
    now += IDLE_MS + 300;
    const [settling] = engine.tick(now);
    expect(settling?.progress).toBeCloseTo(0.5);
    expect(settling?.moving).toBe(true);
    engine.order('chili', { kind: 'goto', node: at(nav, 1, 0.5) });
    const [back] = engine.tick(now + 100);
    expect(back?.state).toBe(settling?.state);
    expect(back?.progress).toBeLessThan(0.5);
    expect(back?.progress).toBeGreaterThan(0);
    expect(back?.x).toBe(settling?.x);
  });

  it('walks through the door to the place, facing the way it goes, then idles and rests', () => {
    const engine = start([cat('chili', 1, 0.5)]);
    const goal = at(nav, 7, 2.5);
    expect(engine.order('chili', { kind: 'goto', node: goal })).toBe(true);
    const states = new Set<string>();
    let before: Posed | undefined;
    let arrived = 0;
    run(engine, 50, 40_000, ([pose], now) => {
      if (!pose) return;
      states.add(pose.state);
      if (pose.state === 'walk' && before?.state === 'walk' && pose.speed === WALK_SPEED) {
        const [dx, dz] = [pose.x - before.x, pose.z - before.z];
        if (Math.hypot(dx, dz) > 1e-6)
          expect(Math.abs(turnBetween(pose.yaw, yawTowards(dx, dz)))).toBeLessThan(0.13);
        expect(Math.hypot(dx, dz)).toBeLessThanOrEqual(WALK_SPEED * 0.05 + 1e-6);
      }
      if (pose.x > 3.9 && pose.x < 4.1) expect(pose.z > 1 && pose.z < 1.9).toBe(true);
      if (!arrived && pose.state === 'idle') arrived = now;
      before = pose;
    });
    expect(arrived).toBeGreaterThan(0);
    expect(before).toMatchObject({ moving: false, speed: 0 });
    expect(['sit', 'lie']).toContain(before?.state);
    expect(before?.x).toBeCloseTo(nav.nodes[goal]?.x ?? 0, 5);
    expect(before?.z).toBeCloseTo(nav.nodes[goal]?.z ?? 0, 5);
    expect([...states].sort()).toEqual(expect.arrayContaining(['idle', 'walk']));
    expect(arrived + IDLE_MS).toBeLessThan(40_000);
  });

  it('jumps onto furniture and down again', () => {
    const engine = start([cat('chili', 3, 2.5)]);
    const top = at(nav, 1.3, 1.3, 0.7);
    engine.order('chili', { kind: 'goto', node: top });
    const up = new Set<string>();
    let highest = 0;
    const onTop = run(engine, 50, 20_000, ([pose]) => {
      if (!pose) return;
      up.add(pose.state);
      highest = Math.max(highest, pose.y);
    })[0];
    expect(up.has('jump-up')).toBe(true);
    expect(onTop).toMatchObject({ y: 0.7, moving: false });
    expect(highest).toBeGreaterThan(0.7);

    engine.order('chili', { kind: 'goto', node: at(nav, 3, 2.5) });
    const down = new Set<string>();
    const onFloor = run(engine, 20_050, 40_000, ([pose]) => pose && down.add(pose.state))[0];
    expect(down.has('jump-down')).toBe(true);
    expect(onFloor).toMatchObject({ y: 0, moving: false });
  });

  it('takes the stairs, and is on the upper level when it is up', () => {
    const engine = start([cat('chili', 5, 0.7)]);
    engine.order('chili', { kind: 'goto', node: at(nav, 7.5, 0.7, 1) });
    const heights = new Set<string>();
    const [pose] = run(engine, 50, 30_000, ([now]) => now && heights.add(now.y.toFixed(1)));
    expect(pose).toMatchObject({ y: 1, levelId: 'high', moving: false });
    expect(heights.size).toBeGreaterThanOrEqual(6);
  });

  it('refuses an order it cannot follow or an unknown cat', () => {
    const shut = buildNav(twoRooms(), { closed: [DOORWAY] });
    const engine = createEngine({ rng: seeded(1), floorOf: () => 0 });
    engine.setActors([cat('chili', 1, 0.5)]);
    engine.setNav(shut);
    engine.tick(0);
    expect(engine.order('chili', { kind: 'goto', node: at(shut, 7, 2.5) })).toBe(false);
    expect(engine.order('pepper', { kind: 'trip' })).toBe(false);
  });

  it('finishes a jump and follows only the latest target, even if the graph is rebuilt', () => {
    const jumper = start([cat('chili', 1.3, 0.75)]);
    jumper.order('chili', { kind: 'goto', node: at(nav, 1.3, 1.3, 0.7) });
    let now = 0;
    while (now < 5000 && jumper.tick(now)[0]?.state !== 'jump-up') now += 20;
    now += 380;
    const airborne = jumper.tick(now)[0];
    expect(airborne?.state).toBe('jump-up');
    expect(jumper.order('chili', { kind: 'pet' })).toBe(false);
    expect(jumper.order('chili', { kind: 'goto', node: at(nav, 3, 2.5) })).toBe(true);
    const target = at(nav, 0.5, 0.5);
    expect(jumper.order('chili', { kind: 'goto', node: target })).toBe(true);
    jumper.setNav(buildNav(twoRooms()));
    expect(jumper.tick(now)[0]).toEqual(airborne);
    const [back] = run(jumper, now + 50, now + 15000);
    expect(back).toMatchObject({ moving: false, x: nav.nodes[target]?.x, z: nav.nodes[target]?.z });
  });

  it('can be sent elsewhere while it walks', () => {
    const engine = start([cat('chili', 1, 0.5)]);
    engine.order('chili', { kind: 'goto', node: at(nav, 7, 2.5) });
    run(engine, 50, 2000);
    const back = at(nav, 0.5, 0.5);
    expect(engine.order('chili', { kind: 'goto', node: back })).toBe(true);
    const [pose] = run(engine, 2050, 30_000);
    expect(pose?.x).toBeCloseTo(nav.nodes[back]?.x ?? 0, 5);
    expect(pose?.moving).toBe(false);
  });

  it('still goes to the same place when the home changes on its way and every node is numbered anew', () => {
    const engine = start([cat('chili', 1, 0.5)]);
    const goal = at(nav, 7, 2.5);
    const place = nav.nodes[goal];
    engine.order('chili', { kind: 'goto', node: goal });
    run(engine, 50, 1500);
    const moved = buildNav(twoRooms([{ polygon: box(4.6, 0.2, 5, 0.6), bottom: 0, top: 2 }]));
    expect(moved.nodes[goal]).not.toMatchObject({ x: place?.x, z: place?.z });
    engine.setNav(moved);
    const [pose] = run(engine, 1550, 40_000);
    expect(pose?.moving).toBe(false);
    expect(pose?.x).toBeCloseTo(place?.x ?? 0, 5);
    expect(pose?.z).toBeCloseTo(place?.z ?? 0, 5);
    expect(pose?.y).toBe(0);
  });

  it('stops where it is when the home changes and its way is gone', () => {
    const engine = start([cat('chili', 1, 0.5)]);
    engine.order('chili', { kind: 'goto', node: at(nav, 7, 2.5) });
    run(engine, 50, 1500);
    engine.setNav(buildNav(twoRooms(), { closed: [DOORWAY] }));
    const [pose] = run(engine, 1550, 20_000);
    expect(pose?.moving).toBe(false);
    expect(pose?.x).toBeLessThan(3.9);
  });
});

describe('cats that wander', () => {
  it('stay where they are while wandering is off', () => {
    const engine = start([cat('chili', 1, 0.5)]);
    const [pose] = run(engine, 50, PAUSE_MS[1] * 2);
    expect(pose).toMatchObject({ state: 'sit', moving: false });
    expect(engine.wakeAt()).toBeUndefined();
  });

  it('set off after a pause, arrive, and pause again', () => {
    const engine = start([cat('chili', 1, 0.5)]);
    engine.setWander(true);
    engine.tick(50);
    const wake = engine.wakeAt() ?? 0;
    expect(wake).toBeGreaterThanOrEqual(PAUSE_MS[0] * 0.45);
    expect(wake).toBeLessThanOrEqual(50 + PAUSE_MS[1]);
    expect(run(engine, 100, wake - 100)[0]?.moving).toBe(false);
    let walked = 0;
    let rests = 0;
    let moving = false;
    run(engine, wake, wake + 400_000, ([pose]) => {
      if (!pose) return;
      if (pose.state === 'walk') walked += 1;
      if (moving && !pose.moving) rests += 1;
      moving = pose.moving;
    });
    expect(walked).toBeGreaterThan(20);
    expect(rests).toBeGreaterThanOrEqual(2);
  });

  it('take a walk at once when asked for a trip', () => {
    const engine = start([cat('chili', 1, 0.5)]);
    expect(engine.order('chili', { kind: 'trip' })).toBe(true);
    expect(run(engine, 50, 500)[0]).toMatchObject({ moving: true });
  });
});

describe('a slow renderer', () => {
  it('does not slow a cat down: a frame every 400 ms covers the same ground', () => {
    const goal = at(nav, 7, 2.5);
    const arrival = (every: number) => {
      const engine = start([cat('chili', 1, 0.5)]);
      engine.order('chili', { kind: 'goto', node: goal });
      for (let now = every; now <= 60_000; now += every)
        if (engine.tick(now)[0]?.state === 'idle') return now;
      return Infinity;
    };
    expect(Math.abs(arrival(400) - arrival(50))).toBeLessThanOrEqual(400);
  });

  it('takes a short trip to the same near place whatever the dice say, and is at rest soon', () => {
    const ends = [1, 2, 3, 4, 5].map((seed) => {
      const engine = start([cat('chili', 1, 0.5)], seeded(seed));
      expect(engine.order('chili', { kind: 'trip', short: true })).toBe(true);
      let rested = Infinity;
      const [pose] = run(engine, 50, 15_000, ([now], at) => {
        if (now && !now.moving) rested = Math.min(rested, at);
      });
      expect(pose?.moving).toBe(false);
      expect(rested).toBeLessThanOrEqual(12_000);
      const far = Math.hypot((pose?.x ?? 0) - 1, (pose?.z ?? 0) - 0.5);
      expect(far).toBeGreaterThanOrEqual(1);
      expect(far).toBeLessThan(1.5);
      return `${pose?.x} ${pose?.z} ${rested}`;
    });
    expect(new Set(ends).size).toBe(1);
  });

  it('keeps a trip within reach, so that it ends in good time', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const engine = start([cat('chili', 1, 0.5)], seeded(seed));
      expect(engine.order('chili', { kind: 'trip' })).toBe(true);
      const [pose] = run(engine, 50, 45_000);
      expect(pose?.moving).toBe(false);
      expect(Math.hypot((pose?.x ?? 0) - 1, (pose?.z ?? 0) - 0.5)).toBeLessThanOrEqual(MAX_TRIP);
    }
  });
});

describe('two cats', () => {
  it('keep apart: one waits, goes round or gives up, and both come to rest', () => {
    const engine = start([cat('chili', 3, 1.45), cat('pepper', 5, 1.45)]);
    engine.order('chili', { kind: 'goto', node: at(nav, 5.6, 1.45) });
    engine.order('pepper', { kind: 'goto', node: at(nav, 2.4, 1.45) });
    let nearest = Infinity;
    const poses = run(engine, 50, 60_000, ([a, b]) => {
      if (a && b) nearest = Math.min(nearest, Math.hypot(a.x - b.x, a.z - b.z));
    });
    expect(nearest).toBeGreaterThan(KEEP_APART * 0.6);
    expect(poses.every((pose) => !pose.moving)).toBe(true);
  });

  it('do not plan through each other', () => {
    const engine = start([cat('chili', 3, 1.45), cat('pepper', 4, 1.45)]);
    expect(engine.order('chili', { kind: 'goto', node: at(nav, 5.6, 1.45) })).toBe(false);
    const poses = run(engine, 50, 5000);
    expect(poses[0]?.x).toBeCloseTo(3, 0);
  });
});

describe('resting and reacting to touch', () => {
  function activity(choice: number, lying = false) {
    const actor = cat('chili', 2.5, 2.5);
    if (lying) actor.rest.state = 'lie';
    const engine = start([actor], () => choice);
    engine.setWander(true);
    const now = engine.wakeAt() ?? 0;
    const [first] = engine.tick(now);
    return { engine, now, first };
  }

  it.each([5, 10, 30, 60])('puts the paw down before rising from a wash at %i fps', (fps) => {
    const { engine, now, first } = activity(0.5);
    expect(first?.clip).toBe('groom');
    const [washing] = engine.tick(now + 1000, [
      { id: 'chili', command: { kind: 'goto', node: at(nav, 3.5, 2.5) } },
    ]);
    expect(washing?.clip).toBe('groom');
    const seen = new Set<string>();
    for (let i = 1; i <= 3 * fps; i++) {
      const pose = engine.tick(now + 1000 + (1000 * i) / fps)[0];
      if (!pose) continue;
      seen.add(pose.clip ?? pose.state);
      if (pose.clip) expect(pose).toMatchObject({ x: 2.5, z: 2.5, distance: 0 });
    }
    expect([...seen].slice(0, 3)).toEqual(['groom', 'sit', 'walk']);
  });

  it('honours petting before a spontaneous wash due on the same frame', () => {
    const engine = start([cat('chili', 2, 2)], () => 0.5);
    engine.setWander(true);
    const now = engine.wakeAt() ?? 0;
    engine.tick(now, [{ id: 'chili', command: { kind: 'pet' } }]);
    expect(engine.tick(now + 500)[0]).toMatchObject({ clip: 'sit', reaction: { lean: 1 } });
  });

  it('can return a weight shift before the grooming paw leaves the ground', () => {
    const { engine, now } = activity(0.5);
    engine.tick(now + 100, [{ id: 'chili', command: { kind: 'stroke', side: 0.8 } }]);
    expect(engine.tick(now + 160)[0]?.progress).toBeLessThan(0.02);
    expect(engine.tick(now + 600)[0]).toMatchObject({ clip: 'sit', reaction: { lean: 1 } });
  });

  it('acknowledges a stroke with an ear and only leans once the grooming paw returns', () => {
    const { engine, now } = activity(0.5);
    engine.tick(now + 1000);
    engine.order('chili', { kind: 'stroke', side: -1 });
    expect(engine.tick(now + 1300)[0]).toMatchObject({
      clip: 'groom',
      reaction: { ear: 1, lean: 0 },
    });
    const [held] = engine.tick(now + 3000);
    expect(held).toMatchObject({ clip: 'sit', moving: false, reaction: { lean: 1, side: -1 } });
    expect(engine.wakeAt()).toBeUndefined();
    engine.tick(now + 5000, [{ id: 'chili', command: { kind: 'stroke', side: 1 } }]);
    expect(engine.tick(now + 5100)[0]?.reaction.side).toBeCloseTo(-0.5);
    engine.order('chili', { kind: 'release' });
    expect(engine.tick(now + 5600)[0]).toMatchObject({
      moving: false,
      reaction: { ear: 0, lean: 0 },
    });
    expect(engine.wakeAt()).toBeGreaterThan(now + 5600);
  });

  it('forgets a cancelled stroke and keeps the original trip separate from autonomous gestures', () => {
    const { engine, now } = activity(0.45);
    engine.order('chili', { kind: 'stroke', side: 0.5 });
    engine.tick(now + 100);
    engine.order('chili', { kind: 'release' });
    const [rest] = run(engine, now + 150, now + 3000);
    expect(rest).toMatchObject({ moving: false, clip: 'sit', reaction: { ear: 0, lean: 0 } });
  });

  it('folds down without standing and holds a lounge until the next trip', () => {
    const fold = activity(0.9);
    expect(fold.first?.clip).toBe('fold');
    expect(fold.engine.tick(fold.now + 1200)[0]).toMatchObject({ clip: 'lie', moving: false });
    const { engine, now, first } = activity(0.6, true);
    expect(first?.clip).toBe('lounge');
    expect(engine.tick(now + 1000)[0]).toMatchObject({
      clip: 'lounge',
      progress: 1,
      moving: false,
    });
    expect(engine.wakeAt()).toBeCloseTo(PAUSE_MS[0] + 0.6 * (PAUSE_MS[1] - PAUSE_MS[0]));
    engine.order('chili', { kind: 'goto', node: at(nav, 3.5, 2.5) });
    expect(engine.tick(now + 1400)[0]?.progress).toBeCloseTo(0.5);
    expect(engine.tick(now + 1900)[0]).toMatchObject({ clip: 'lie', distance: 0 });
    expect(engine.tick(now + 3000)[0]?.distance).toBeGreaterThan(0);
  });

  it('responds at rest after a long pause with wandering off and settles after a short pet', () => {
    const engine = start([cat('chili', 2, 2)]);
    expect(engine.tick(90000, [{ id: 'chili', command: { kind: 'pet' } }])[0]).toMatchObject({
      moving: true,
      reaction: { lean: 0 },
    });
    expect(engine.tick(90400)[0]?.reaction.lean).toBe(1);
    expect(engine.tick(92000)[0]).toMatchObject({ moving: false, reaction: { lean: 0 } });
    expect(engine.wakeAt()).toBeUndefined();
  });
});

describe('a cat the home sees live', () => {
  const spot = (x: number, z: number, y = 0) => ({ x, y, z, levelId: 'low' });

  function seen(x: number, z: number) {
    const engine = start([cat('chili', 1, 0.5), cat('pepper', 1, 2.5)]);
    engine.setWander(true);
    engine.follow('chili', spot(x, z));
    const [pose] = engine.tick(50);
    return { engine, pose };
  }

  it('stands where it was seen first, without walking there', () => {
    const { pose } = seen(3, 2);
    expect(pose).toMatchObject({ id: 'chili', x: 3, z: 2, state: 'sit', distance: 0 });
  });

  it('walks to a place it reaches within three seconds and runs further', () => {
    expect(paceFor(RUN_AFTER_SECONDS * WALK_SPEED - 0.01)).toBe('walk');
    expect(paceFor(RUN_AFTER_SECONDS * WALK_SPEED + 0.01)).toBe('run');
    const near = seen(2, 2);
    near.engine.follow('chili', spot(3.5, 2.5));
    const walked: string[] = [];
    const [there] = run(near.engine, 100, 8000, ([pose]) => walked.push(pose?.state ?? ''));
    expect(walked).toContain('walk');
    expect(walked).not.toContain('run');
    expect(Math.hypot((there?.x ?? 0) - 3.5, (there?.z ?? 0) - 2.5)).toBeLessThan(0.01);

    const far = seen(2, 2);
    far.engine.follow('chili', spot(7.5, 2.5));
    let fastest = 0;
    const states = new Set<string>();
    const [end] = run(far.engine, 100, 10000, ([pose]) => {
      states.add(pose?.state ?? '');
      fastest = Math.max(fastest, pose?.speed ?? 0);
    });
    expect(states.has('run')).toBe(true);
    expect(fastest).toBeCloseTo(RUN_SPEED);
    expect(Math.hypot((end?.x ?? 0) - 7.5, (end?.z ?? 0) - 2.5)).toBeLessThan(0.01);
  });

  it('goes round the wall through the doorway', () => {
    const { engine } = seen(3, 0.5);
    engine.follow('chili', spot(5, 0.5));
    run(engine, 100, 10000, ([pose]) => {
      if (pose && pose.x > 3.85 && pose.x < 4.15) expect(pose.z).toBeGreaterThan(0.95);
    });
  });

  it('moves straight to a place the navigation has no node near', () => {
    const { engine } = seen(2, 2);
    engine.follow('chili', spot(2.8, 0.5, 2));
    const [end] = run(engine, 100, 6000);
    expect(end).toMatchObject({ x: 2.8, z: 0.5, y: 2 });
  });

  it('never wanders, takes no orders and does not wait for the other cat', () => {
    const { engine } = seen(1, 1);
    expect(engine.order('chili', { kind: 'trip' })).toBe(false);
    expect(engine.order('chili', { kind: 'goto', node: at(nav, 3, 2) })).toBe(false);
    engine.follow('chili', spot(1, 2.45));
    run(engine, 100, 200_000);
    const [chili] = engine.tick(200_050);
    expect(chili).toMatchObject({ x: 1, z: 2.45, moving: false });
  });

  describe('off the floor', () => {
    const chairNav = buildNav(
      twoRooms([{ polygon: box(2.5, 1.8, 3.1, 2.4), bottom: 0, top: SEAT }]),
    );
    function seenOnFloor() {
      const engine = createEngine({ rng: seeded(7), floorOf: () => 0 });
      engine.setActors([cat('chili', 1, 0.5)]);
      engine.setNav(chairNav);
      engine.follow('chili', spot(2, 2.6));
      engine.tick(50);
      return engine;
    }

    it('jumps onto the chair it is seen on, sits on its seat, and jumps down to the floor', () => {
      const engine = seenOnFloor();
      engine.follow('chili', spot(2.8, 2.1, SEAT + 0.07));
      const up = new Set<string>();
      const [onSeat] = run(engine, 100, 10_000, ([pose]) => pose && up.add(pose.state));
      expect(up.has('jump-up')).toBe(true);
      expect(onSeat).toMatchObject({ x: 2.8, z: 2.1, y: SEAT, moving: false });

      engine.follow('chili', spot(2, 2.6));
      const down = new Set<string>();
      const [onFloor] = run(engine, 10_050, 20_000, ([pose]) => pose && down.add(pose.state));
      expect(down.has('jump-down')).toBe(true);
      expect(onFloor).toMatchObject({ x: 2, z: 2.6, y: 0, moving: false });
    });

    it('stands on the seat when it is first seen there', () => {
      const engine = createEngine({ rng: seeded(7), floorOf: () => 0 });
      engine.setActors([cat('chili', 1, 0.5)]);
      engine.setNav(chairNav);
      engine.follow('chili', spot(2.8, 2.1, SEAT + 0.05));
      const [pose] = engine.tick(50);
      expect(pose).toMatchObject({ x: 2.8, z: 2.1, y: SEAT, distance: 0 });
    });

    it('jumps up and down without a navigation, as in Locate', () => {
      const engine = createEngine({ rng: seeded(7), floorOf: () => 0 });
      engine.setActors([cat('chili', 1, 0.5)]);
      engine.follow('chili', spot(2, 2.6));
      engine.tick(50);
      engine.follow('chili', spot(2.8, 2.1, SEAT));
      const states = new Set<string>();
      const [onSeat] = run(engine, 100, 6000, ([pose]) => pose && states.add(pose.state));
      expect(states.has('jump-up')).toBe(true);
      expect(onSeat).toMatchObject({ x: 2.8, z: 2.1, y: SEAT });
      engine.follow('chili', spot(2, 2.6));
      states.clear();
      const [onFloor] = run(engine, 6050, 12_000, ([pose]) => pose && states.add(pose.state));
      expect(states.has('jump-down')).toBe(true);
      expect(onFloor).toMatchObject({ x: 2, z: 2.6, y: 0 });
    });

    it('jumps to the measured height where the home has no furniture top', () => {
      const engine = seenOnFloor();
      engine.follow('chili', spot(2, 1.4, 0.5));
      const states = new Set<string>();
      const [end] = run(engine, 100, 10_000, ([pose]) => pose && states.add(pose.state));
      expect(states.has('jump-up')).toBe(true);
      expect(end).toMatchObject({ x: 2, z: 1.4, y: 0.5 });
    });
  });

  it('wanders again once the home stops seeing it', () => {
    const { engine } = seen(2, 2);
    engine.follow('chili', undefined);
    engine.tick(100);
    expect(engine.order('chili', { kind: 'trip' })).toBe(true);
  });
});
