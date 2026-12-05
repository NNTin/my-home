import { angleDiff, rotate, type Vec2 } from '@my-home/shared';
import { describe, expect, it } from 'vitest';
import type { LocateMap, Segment } from './map';
import type { PlanPoint } from './match';
import { TrajectoryTracker } from './trajectory';
import { fitTrajectory } from './trajectory-fit';
import { firstIntersection, resolvedRoom, trajectoryMap } from './trajectory-map';
import type { WalkingPose, WalkingView } from './trajectory-views';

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
    expect(first?.position?.room).toBe('Study');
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
    tracker.reset();
    expect(tracker.complete(work, []).position).toBeNull();
    expect(tracker.status).toBe('lost');
  });

  it('leaves the room label open at a sketch boundary', () => {
    const floor = model();
    expect(resolvedRoom(floor, { x: 4.55, z: 1.8 })).toBe(-1);
    expect(resolvedRoom(floor, { x: 5.0, z: 1.8 })).toBe(1);
  });
});
