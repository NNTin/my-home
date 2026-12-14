import { describe, expect, it } from 'vitest';
import type { Actor } from '../../actors/actor';
import { DOORWAY, twoRooms } from '../../test/navWorld';
import {
  createEngine,
  IDLE_MS,
  KEEP_APART,
  MAX_TRIP,
  PAUSE_MS,
  turnBetween,
  WALK_SPEED,
  yawTowards,
  type Engine,
  type Posed,
} from './engine';
import { buildNav, nearestNode, type Nav } from './nav';

const nav = buildNav(twoRooms());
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

  it('refuses an order it cannot follow, an unknown cat, and an order in the middle of a jump', () => {
    const shut = buildNav(twoRooms(), { closed: [DOORWAY] });
    const engine = createEngine({ rng: seeded(1), floorOf: () => 0 });
    engine.setActors([cat('chili', 1, 0.5)]);
    engine.setNav(shut);
    engine.tick(0);
    expect(engine.order('chili', { kind: 'goto', node: at(shut, 7, 2.5) })).toBe(false);
    expect(engine.order('pepper', { kind: 'trip' })).toBe(false);

    const jumper = start([cat('chili', 1.3, 0.75)]);
    jumper.order('chili', { kind: 'goto', node: at(nav, 1.3, 1.3, 0.7) });
    let refused = false;
    run(jumper, 50, 10_000, ([pose]) => {
      if (pose?.state === 'jump-up' && !refused)
        refused = !jumper.order('chili', { kind: 'goto', node: at(nav, 3, 2.5) });
    });
    expect(refused).toBe(true);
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
    expect(wake).toBeGreaterThanOrEqual(PAUSE_MS[0]);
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
