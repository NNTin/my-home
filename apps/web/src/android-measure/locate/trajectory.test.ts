import { angleDiff, rotate, type Vec2 } from '@my-home/shared';
import { describe, expect, it } from 'vitest';
import { IDENTITY, toHome } from './frame';
import type { LocateMap, Segment } from './map';
import type { PlanPoint } from './match';
import { TrajectoryTracker } from './trajectory';
import { fitTrajectory } from './trajectory-fit';
import { firstIntersection, resolvedRoom, trajectoryMap } from './trajectory-map';
import type { WalkingPose, WalkingView } from './trajectory-views';
import { WalkAlignment } from './walk-alignment';
import { WalkFloor } from './walk-floor';
import { WalkRooms } from './walk-rooms';

const FRONT: Vec2[] = [
  [0, 0],
  [4.5, 0],
  [4.5, 3.8],
  [0, 3.8],
];
const BACK: Vec2[] = [
  [4.5, 0],
  [7.5, 0],
  [7.5, 5.6],
  [4.5, 5.6],
];
const segment = ([ax, az]: Vec2, [bx, bz]: Vec2): Segment => ({
  ax,
  az,
  bx,
  bz,
  weight: 1,
  levelId: 'test',
});

function walls(door: number, halfWidth: number): Segment[] {
  return [
    segment([0, 0], [7.5, 0]),
    segment([7.5, 0], [7.5, 5.6]),
    segment([7.5, 5.6], [4.5, 5.6]),
    segment([4.5, 5.6], [4.5, door + halfWidth]),
    segment([4.5, door - halfWidth], [4.5, 0]),
    segment([4.5, 3.8], [0, 3.8]),
    segment([0, 3.8], [0, 0]),
  ];
}

function model(similarRooms = false) {
  const segments = walls(2.05, 0.43);
  const paths = walls(2.05, 0.81);
  const areas = [FRONT, BACK];
  if (similarRooms) {
    const copy = ({ ax, bx, ...rest }: Segment) => ({ ax: ax + 12, bx: bx + 12, ...rest });
    const shift = (polygon: Vec2[]) => polygon.map(([x, z]): Vec2 => [x + 12, z]);
    segments.push(...segments.map(copy));
    paths.push(...paths.map(copy));
    areas.push(...areas.map(shift));
  }
  const map: LocateMap = {
    segments,
    scored: segments,
    known: [],
    recovery: {
      levelId: 'test',
      areas,
      names: ['Hall', 'Study', 'Other hall', 'Other study'],
      pathWalls: paths,
      doors: [
        {
          ...segment([4.5, 1.62], [4.5, 2.48]),
          id: 'door',
          wallId: 'partition',
          halfThickness: 0.1,
        },
      ],
    },
  };
  const result = trajectoryMap(map);
  if (!result) throw new Error('test floor has rooms and walls');
  return result;
}

function toSession({ x, z }: PlanPoint): PlanPoint {
  const [rx, rz] = rotate([x, z], 0.73);
  return { x: rx + 23, z: rz - 9 };
}

function view(at: PlanPoint, t: number, facing = 0): WalkingView {
  const pose = { ...toSession(at), t, yaw: facing + 0.73 };
  const points = Array.from({ length: 28 }, (_, index) => {
    const a = facing + (2 * Math.PI * index) / 28;
    const far = { x: at.x + 5.5 * Math.cos(a), z: at.z + 5.5 * Math.sin(a) };
    const extent = Math.min(1, firstIntersection(at, far, walls(1.8, 0.43)));
    const distance = index % 8 === 0 ? 0.68 * extent : extent;
    return toSession({ x: at.x + (far.x - at.x) * distance, z: at.z + (far.z - at.z) * distance });
  });
  return { pose, points };
}

function steps() {
  return [
    ...Array.from({ length: 12 }, (_, i) => ({ x: 0.85 + i * 0.54, z: 1.8 })),
    ...Array.from({ length: 7 }, (_, i) => ({ x: 6.79, z: 2.25 + i * 0.46 })),
  ];
}

function submit(tracker: TrajectoryTracker, observation: WalkingView) {
  tracker.step(observation.pose);
  tracker.observe(observation);
  const work = tracker.takeWork();
  return work ? tracker.complete(work, fitTrajectory(tracker.map, work.input)) : null;
}

describe('continuous Android localization', () => {
  it('uses translation to recover the floor alignment and follows the phone across a shifted opening', () => {
    const tracker = new TrajectoryTracker(model());
    const result = steps().map((at, i) => submit(tracker, view(at, i * 800)));
    const first = result.find((update) => update?.position);
    if (!first?.position) throw new Error('there should be a verified first fix');
    const reference = steps()[Math.round(first.t / 800)];
    expect(first.position.room).toBe(reference && reference.x < 4.5 ? 'Hall' : 'Study');
    const now = { x: 6.7, z: 5.15 };
    const pose: WalkingPose = { ...toSession(now), yaw: 0.73, t: 15_000 };
    tracker.step(pose);
    const tracked = tracker.position(pose);
    if (!tracked) throw new Error('the translated walk establishes its location');
    expect(tracked.room).toBe('Study');
    expect(Math.hypot(tracked.x - now.x, tracked.z - now.z)).toBeLessThan(0.5);
    if (tracked.yaw === null) throw new Error('a whole translated walk resolves the heading');
    expect(Math.abs(angleDiff(tracked.yaw, 0))).toBeLessThan(0.12);
  }, 30_000);

  it('keeps mirrored-quality alternatives from publishing a wrong room', () => {
    const tracker = new TrajectoryTracker(model(true));
    const result = steps().map((at, i) => submit(tracker, view(at, i * 800)));
    expect(result.some((update) => update?.best)).toBe(true);
    expect(result.every((update) => !update?.position)).toBe(true);
  }, 30_000);

  it('waits for movement and invalidates outstanding work after a tracking reset', () => {
    const tracker = new TrajectoryTracker(model());
    for (let i = 0; i < 10; i++) {
      expect(submit(tracker, view({ x: 2, z: 1.8 }, i * 800, i / 2))).toBeNull();
    }
    for (const [i, at] of steps().entries()) {
      const observation = view(at, 8_000 + i * 800);
      tracker.step(observation.pose);
      tracker.observe(observation);
    }
    const work = tracker.takeWork();
    if (!work) throw new Error('the translated segment should schedule a search');
    const lateFit = { plan: IDENTITY, score: 1, depth: 1, outside: 0, conflicts: 0, crossings: 0 };
    expect(tracker.complete(work, [lateFit], work.capture.t + 11_000).best).toBeUndefined();
    tracker.reset();
    expect(tracker.complete(work, []).position).toBeNull();
    expect(tracker.status).toBe('lost');
  });

  it('leaves the room label open at a sketch boundary', () => {
    const floor = model();
    expect(resolvedRoom(floor, { x: 4.55, z: 1.8 })).toBe(-1);
    expect(resolvedRoom(floor, { x: 5.0, z: 1.8 })).toBe(1);
  });

  it('keeps the existing label alongside a wall and checks a crossing before switching rooms', () => {
    const rooms = new WalkRooms(model());
    const observe = (x: number, z: number, t: number) => {
      const pose = { x, z, t, yaw: 0 };
      return rooms.observe(pose, IDENTITY, pose, [pose]);
    };
    expect(observe(4.0, 1.8, 0).room).toBe('Hall');
    expect(observe(4.3, 1.8, 130).room).toBe('Hall');
    expect(observe(4.4, 1.72, 270).room).toBe('Hall');
    expect(observe(4.51, 1.55, 390).room).toBeNull();
    expect(observe(4.53, 1.55, 560).room).toBeNull();
    expect(observe(4.74, 1.55, 700).room).toBe('Study');
    expect(observe(4.45, 1.55, 870).room).toBeNull();
    expect(observe(4.1, 1.55, 1150).room).toBe('Hall');
  });

  it('moves smoothly from a tracking correction and snaps to a verified recovery', () => {
    const align = new WalkAlignment();
    const pivot = { x: 5, z: 3 };
    align.accept(IDENTITY, pivot, 0, 'first fix');
    const target = { ...IDENTITY, tx: 0.84, yaw: 0.04 };
    const change = align.accept(target, pivot, 1000, 'tracking');
    const halfway = align.at(1000 + change.durationMs / 2);
    if (!halfway) throw new Error('alignment exists during the blend');
    expect(align.at(1000)).toEqual(IDENTITY);
    expect(toHome(halfway, pivot.x, 0, pivot.z).x).toBeCloseTo(
      (pivot.x + toHome(target, pivot.x, 0, pivot.z).x) / 2,
    );
    expect(align.at(1000 + change.durationMs)).toEqual(target);
    align.clear();
    expect(align.accept(IDENTITY, pivot, 2500, 'recovery').durationMs).toBe(0);
    expect(align.at(2500)).toEqual(IDENTITY);
  });

  it('starts on plausible local-floor and can correct it with a stable floor hit', () => {
    const floor = new WalkFloor();
    expect(floor.observe(100, 1.25, 0.48)).toBeNull();
    expect(floor.observe(500, 1.25, undefined)).toEqual({ y: 0, how: 'local-floor' });
    expect(floor.observe(520, 1.25, -0.15)).toBeNull();
    expect(floor.observe(700, 1.25, -0.15)).toEqual({ y: -0.15, how: 'hit test' });
    expect(floor.observe(800, 1.25, 0)).toBeNull();
  });
});
