import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { propertyConfig } from '../../../../packages/shared/test-fixtures/property';
import {
  actorOf,
  IDLE_HOME_MS,
  IDLE_THERE_MS,
  restPose,
  strollAt,
  strollMs,
  turnBetween,
  WALK_SPEED,
  yawTowards,
} from './stroll';

const actor = {
  rest: { levelId: 'souterrain', x: 1, z: 2, yaw: 0.5, state: 'sit' as const },
  stretch: { x: 4, z: 6 },
};

const coordinate = fc.double({ min: -20, max: 20, noNaN: true });
const anyActor = fc.record({
  rest: fc.record({
    levelId: fc.constant('level'),
    x: coordinate,
    z: coordinate,
    yaw: fc.double({ min: -Math.PI, max: Math.PI, noNaN: true }),
    state: fc.constantFrom('sit' as const, 'lie' as const),
  }),
  stretch: fc.record({ x: coordinate, z: coordinate }),
});

describe('an actor of the home', () => {
  it('is read from the plan points of the home file, its yaw from degrees', () => {
    const point = (x: number, z: number) => ({
      x: { value: x, source: 'mock' as const },
      z: { value: z, source: 'mock' as const },
    });
    const listed = {
      id: 'chili',
      name: 'Chili',
      model: 'cat.chili' as const,
      rest: {
        levelId: 'souterrain',
        at: point(1, 2),
        yaw: { value: 90, source: 'mock' as const },
        state: 'lie' as const,
      },
    };
    expect(actorOf(listed)).toEqual({
      id: 'chili',
      name: 'Chili',
      model: 'cat.chili',
      rest: { levelId: 'souterrain', x: 1, z: 2, yaw: Math.PI / 2, state: 'lie' },
    });
    expect(actorOf({ ...listed, stretch: point(3, 4) }).stretch).toEqual({ x: 3, z: 4 });
  });
});

describe('a stroll', () => {
  it('rests where the home says, in its resting state, without moving', () => {
    expect(restPose(actor)).toEqual({
      x: 1,
      z: 2,
      yaw: 0.5,
      state: 'sit',
      speed: 0,
      moving: false,
    });
    expect(strollAt({ rest: actor.rest }, 5000)).toEqual(restPose(actor));
    expect(strollMs({ rest: actor.rest })).toBe(0);
  });

  it('turns to the stretch, walks there at walking speed, idles, and comes back to rest', () => {
    const out = yawTowards(3, 4);
    const turnMs = (Math.abs(turnBetween(0.5, out)) / 3) * 1000;
    const walkMs = (5 / WALK_SPEED) * 1000;
    expect(strollAt(actor, 0)).toMatchObject({ x: 1, z: 2, yaw: 0.5, state: 'walk', moving: true });
    const half = strollAt(actor, turnMs + walkMs / 2);
    expect(half).toMatchObject({ state: 'walk', speed: WALK_SPEED, moving: true });
    expect(half.x).toBeCloseTo(2.5);
    expect(half.z).toBeCloseTo(4);
    expect(half.yaw).toBeCloseTo(out);
    const there = strollAt(actor, turnMs + walkMs + IDLE_THERE_MS / 2);
    expect(there).toMatchObject({ x: 4, z: 6, state: 'idle', speed: 0, moving: true });
    const total = strollMs(actor);
    expect(strollAt(actor, total - IDLE_HOME_MS / 2)).toMatchObject({
      x: 1,
      z: 2,
      yaw: 0.5,
      state: 'idle',
    });
    expect(strollAt(actor, total + 1)).toEqual(restPose(actor));
  });

  it('faces the way it walks: forward is where the yaw points', () => {
    const yaw = yawTowards(3, 4);
    expect(-Math.sin(yaw)).toBeCloseTo(3 / 5);
    expect(-Math.cos(yaw)).toBeCloseTo(4 / 5);
  });

  it('never leaves the line between the resting place and the stretch, and always ends at rest', () => {
    fc.assert(
      fc.property(anyActor, fc.double({ min: 0, max: 1.2, noNaN: true }), (any, share) => {
        const total = strollMs(any);
        const pose = strollAt(any, total * share);
        const [dx, dz] = [any.stretch.x - any.rest.x, any.stretch.z - any.rest.z];
        const length = Math.hypot(dx, dz);
        const [px, pz] = [pose.x - any.rest.x, pose.z - any.rest.z];
        const along = length ? (px * dx + pz * dz) / length : 0;
        const across = length ? Math.abs(px * dz - pz * dx) / length : Math.hypot(px, pz);
        expect(across).toBeLessThan(1e-6);
        expect(along).toBeGreaterThan(-1e-6);
        expect(along).toBeLessThan(length + 1e-6);
        expect(pose.moving).toBe(total > 0 && share < 1);
        if (!pose.moving) expect(pose).toEqual(restPose(any));
      }),
      propertyConfig(),
    );
  });

  it('turns the short way round', () => {
    fc.assert(
      fc.property(
        fc.double({ min: -10, max: 10, noNaN: true }),
        fc.double({ min: -10, max: 10, noNaN: true }),
        (from, to) => {
          const turn = turnBetween(from, to);
          expect(Math.abs(turn)).toBeLessThanOrEqual(Math.PI + 1e-9);
          expect(Math.cos(from + turn)).toBeCloseTo(Math.cos(to), 6);
          expect(Math.sin(from + turn)).toBeCloseTo(Math.sin(to), 6);
        },
      ),
      propertyConfig(),
    );
  });
});
