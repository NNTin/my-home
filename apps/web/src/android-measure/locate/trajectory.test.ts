import { angleDiff, rotate, type Vec2 } from '@my-home/shared';
import { describe, expect, it } from 'vitest';
import { IDENTITY, toHome } from './frame';
import type { LocateMap, Segment } from './map';
import type { PlanPoint } from './match';
import { TrajectoryTracker } from './trajectory';
import { fitTrajectory, type TrajectoryFit } from './trajectory-fit';
import { firstIntersection, resolvedRoom, trajectoryMap } from './trajectory-map';
import { trackingBreak, type WalkingPose, type WalkingView } from './trajectory-views';
import { applyPlan, composePlan, invertPlan } from './walk-anchor';
import { WalkAlignment } from './walk-alignment';
import { WalkStart } from './walk-start';
import { WalkFloor } from './walk-floor';
import { CameraHeight } from './walk-height';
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

const NEAR_START = { yaw: 0.12, tx: 0.35, tz: -0.4, ty: 0 };
const NOWHERE: [TrajectoryFit] = [
  { plan: IDENTITY, score: -0.7, depth: 0.37, outside: 0, conflicts: 0.6, crossings: 3 },
];

const WALKED_MS = 18 * 800;
const SETTLED_MS = WALKED_MS + 4 * 2_000;

function walkedAndSettled(tracker: TrajectoryTracker) {
  steps().forEach((at, i) => submit(tracker, view(at, i * 800)));
  for (let n = 1; n <= 4; n++) submit(tracker, view(stepAt(18), WALKED_MS + n * 2_000));
}

function throughWalls(at: PlanPoint, t: number): WalkingView {
  const pose = { ...toSession(at), t, yaw: 0.73 };
  const points = Array.from({ length: 28 }, (_, index) => {
    const a = (2 * Math.PI * index) / 28;
    return toSession({ x: at.x + 5.5 * Math.cos(a), z: at.z + 5.5 * Math.sin(a) });
  });
  return { pose, points };
}

function searched(
  tracker: TrajectoryTracker,
  from: number,
  count: number,
  at: (n: number) => PlanPoint,
  fits: readonly TrajectoryFit[],
  seen: (at: PlanPoint, t: number) => WalkingView = view,
) {
  return Array.from({ length: count }, (_, n) => {
    const observation = seen(at(n), from + (n + 1) * 2_500);
    tracker.step(observation.pose);
    tracker.observe(observation);
    const work = tracker.takeWork();
    return work ? tracker.complete(work, fits) : null;
  }).flatMap((decision) => decision ?? []);
}

function steps() {
  return [
    ...Array.from({ length: 12 }, (_, i) => ({ x: 0.85 + i * 0.54, z: 1.8 })),
    ...Array.from({ length: 7 }, (_, i) => ({ x: 6.79, z: 2.25 + i * 0.46 })),
  ];
}

const SESSION = { yaw: 0.73, tx: 23, tz: -9, ty: 0 };
const ELSEWHERE = composePlan({ yaw: 2.4, tx: 6.2, tz: 4.6, ty: 0 }, invertPlan(SESSION));

function moved(plan: typeof SESSION, observation: WalkingView): WalkingView {
  return {
    pose: applyPlan(plan, observation.pose),
    points: observation.points.map(({ x, z }) => {
      const at = toHome(plan, x, 0, z);
      return { x: at.x, z: at.z };
    }),
  };
}

function stepAt(index: number) {
  const at = steps()[index];
  if (!at) throw new Error(`the walk has no step ${index}`);
  return at;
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
    if (!reference) throw new Error('the first fix comes during the walk');
    expect(Math.hypot(first.position.x - reference.x, first.position.z - reference.z)).toBeLessThan(
      0.3,
    );
    expect([reference.x < 4.5 ? 'Hall' : 'Study', null]).toContain(first.position.room);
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

  it('scores the best pose of a floor-wide search in every other room of the same shape', () => {
    const map = model(true);
    for (const count of [3, 5, 8, 12, 16]) {
      const views = steps()
        .slice(0, count)
        .map((at, i) => view(at, i * 800));
      const path = views.map(({ pose }) => pose);
      const fits = fitTrajectory(map, { views, path, prior: [], global: true });
      const [best] = fits;
      const last = path.at(-1);
      if (!best || !last) throw new Error('the floor-wide search finds a pose');
      const at = toHome(best.plan, last.x, 0, last.z);
      const twin = fits.find(({ plan }) => {
        const other = toHome(plan, last.x, 0, last.z);
        return Math.abs(Math.abs(other.x - at.x) - 12) < 0.4 && Math.abs(other.z - at.z) < 0.4;
      });
      expect(twin?.score).toBeGreaterThan(best.score - 0.05);
    }
  }, 30_000);

  it('keeps mirrored-quality alternatives from publishing a wrong room', () => {
    const tracker = new TrajectoryTracker(model(true));
    const result = steps().map((at, i) => submit(tracker, view(at, i * 800)));
    expect(result.some((update) => update?.best)).toBe(true);
    expect(result.every((update) => !update?.position)).toBe(true);
  }, 30_000);

  it('publishes the walk-mode start at once and refines it nearby, also in similar rooms', () => {
    const roughly = (shift: number) =>
      composePlan({ yaw: 0.12, tx: shift + 0.35, tz: -0.4, ty: 0 }, invertPlan(SESSION));
    for (const shift of [0, 12]) {
      const tracker = new TrajectoryTracker(model(true));
      const walk = steps();
      const from = view(stepAt(0), 0).pose;
      tracker.setHint(roughly(shift), from);
      const begun = tracker.position(from);
      expect(begun).toMatchObject({ status: 'start', room: shift ? 'Other hall' : 'Hall' });
      expect(tracker.plan).toBeNull();
      const result = walk.map((at, i) => submit(tracker, view(at, i * 800)));
      expect(result.every((update) => !update || update.position)).toBe(true);
      const first = result.find((update) => update?.position?.status === 'tracking');
      if (!first?.position) throw new Error('the walls refine the start');
      expect(first.t).toBeLessThanOrEqual(5_600);
      expect(first.verification).toBe('the start refined');
      const end = stepAt(walk.length - 1);
      const tracked = tracker.position(view(end, (walk.length - 1) * 800).pose);
      if (!tracked) throw new Error('the refined start is kept through the walk');
      expect(Math.hypot(tracked.x - end.x - shift, tracked.z - end.z)).toBeLessThan(0.3);
      expect(tracker.plan).not.toBeNull();
    }
  }, 30_000);

  it('checks a start against the whole floor less often once it has held up', () => {
    const hint = { plan: SESSION, pose: view(stepAt(0), 0).pose };
    const start = new WalkStart(hint);
    const fit = { plan: SESSION, score: 0.8, depth: 0.7, outside: 0, conflicts: 0, crossings: 0 };
    const floorWide: number[] = [];
    for (let search = 1; search <= 20; search++) {
      const floor = start.wantsFloor();
      if (floor) floorWide.push(search);
      start.judge(model(), [fit], hint.pose, floor, null);
    }
    expect(floorWide).toEqual([2, 4, 10, 15, 20]);
  });

  it('drops a start the walls contradict and finds the position on the whole floor', () => {
    const tracker = new TrajectoryTracker(model());
    const walk = steps();
    const wrong = composePlan({ yaw: 2.4, tx: 6.2, tz: 4.6, ty: 0 }, invertPlan(SESSION));
    tracker.setHint(wrong, view(stepAt(0), 0).pose);
    const result = walk.map((at, i) => submit(tracker, view(at, i * 800)));
    expect(result.some((update) => update?.status === 'pending')).toBe(true);
    const end = stepAt(walk.length - 1);
    const tracked = tracker.position(view(end, (walk.length - 1) * 800).pose);
    if (!tracked) throw new Error('the floor-wide search takes over');
    expect(tracked.status).toBe('tracking');
    expect(Math.hypot(tracked.x - end.x, tracked.z - end.z)).toBeLessThan(0.3);
  }, 30_000);

  it('hands a settled start over to tracking, which keeps the position while the phone stands still', () => {
    const tracker = new TrajectoryTracker(model());
    tracker.setHint(composePlan(NEAR_START, invertPlan(SESSION)), view(stepAt(0), 0).pose);
    walkedAndSettled(tracker);
    expect(tracker.status).toBe('tracking');
    const here = stepAt(18);
    const decisions = searched(tracker, SETTLED_MS, 16, () => here, NOWHERE);
    expect(decisions.length).toBeGreaterThan(8);
    expect(new Set(decisions.map(({ verification }) => verification))).toEqual(
      new Set(['retained on later views']),
    );
    expect(new Set(decisions.map(({ status }) => status))).toEqual(new Set(['tracking']));
    const tracked = decisions.at(-1)?.position;
    if (!tracked) throw new Error('a still phone keeps its position');
    expect(Math.hypot(tracked.x - here.x, tracked.z - here.z)).toBeLessThan(0.3);
  }, 30_000);

  it('drops a start that has not settled when depth contradicts it, or when it fits elsewhere', () => {
    const begin = () => {
      const tracker = new TrajectoryTracker(model());
      tracker.setHint(composePlan(NEAR_START, invertPlan(SESSION)), view(stepAt(0), 0).pose);
      return tracker;
    };
    const walking = searched(begin(), 0, 8, (n) => stepAt(2 * n), NOWHERE);
    expect(walking.at(-1)?.status).toBe('pending');
    const elsewhere = [{ ...NOWHERE[0], plan: ELSEWHERE, score: 0.6, depth: 0.7, conflicts: 0.05 }];
    const still = searched(begin(), 0, 8, (n) => stepAt(2 * n), elsewhere);
    expect(still.at(-1)?.status).toBe('pending');
  }, 30_000);

  it('hands a start over only once it has settled and its refinement stays within the spread', () => {
    const hint = { plan: SESSION, pose: view(stepAt(0), 0).pose };
    const start = new WalkStart(hint);
    const fit = { plan: SESSION, score: 0.8, depth: 0.7, outside: 0, conflicts: 0, crossings: 0 };
    const rival = { ...fit, plan: ELSEWHERE, score: 0.5 };
    const turned = { ...SESSION, yaw: SESSION.yaw + 0.5 };
    const handOver = (current: typeof SESSION) => {
      const verdict = start.judge(model(), [fit, rival], hint.pose, start.wantsFloor(), current);
      expect(verdict.margin).toBeCloseTo(0.3);
      return verdict.kind === 'refined' && verdict.settled;
    };
    const early = Array.from({ length: 4 }, () => handOver(SESSION));
    expect(early).toEqual([false, false, false, false]);
    expect(handOver(turned)).toBe(false);
    expect(handOver(SESSION)).toBe(true);
  });

  it('keeps a verified position without a start through a still spell of unusable depth', () => {
    const tracker = new TrajectoryTracker(model());
    walkedAndSettled(tracker);
    expect(tracker.status).toBe('tracking');
    const here = stepAt(18);
    const decisions = searched(tracker, SETTLED_MS, 16, () => here, NOWHERE, throughWalls);
    expect(decisions.length).toBeGreaterThan(8);
    expect(new Set(decisions.map(({ status }) => status))).toEqual(new Set(['tracking']));
    expect(decisions.at(-1)?.verification).toBe('held while standing still');
    const onward = (n: number) => stepAt(16 - 2 * n);
    const away = searched(tracker, SETTLED_MS + 17 * 2_500, 6, onward, NOWHERE, throughWalls);
    expect(away.at(-1)?.status).toBe('lost');
  }, 30_000);

  it('keeps its views across a re-anchored tracking reset and starts over after a long gap', () => {
    const tracker = new TrajectoryTracker(model());
    const jump = { yaw: 0.4, tx: 3, tz: -2, ty: 0 };
    const walk = steps();
    const result = walk.map((at, i) => {
      const observation = view(at, i * 800);
      if (i === 4) tracker.reanchor();
      return submit(tracker, i >= 4 ? moved(jump, observation) : observation);
    });
    expect(tracker.reanchors).toBe(1);
    expect(result.findIndex((update) => update?.position)).toBeLessThan(8);
    const end = stepAt(walk.length - 1);
    const last = moved(jump, view(end, (walk.length - 1) * 800)).pose;
    const tracked = tracker.position(last);
    if (!tracked) throw new Error('the re-anchored walk keeps its position');
    expect(Math.hypot(tracked.x - end.x, tracked.z - end.z)).toBeLessThan(0.3);
    tracker.reanchor();
    tracker.step({ ...last, t: last.t + 3_000 });
    expect(tracker.status).toBe('lost');
    expect(tracker.takeWork()).toBeNull();
  }, 30_000);

  it('treats a jump no hand can make as a tracking break, sideways or in height', () => {
    const at = (t: number, x: number, y = 1.3): WalkingPose => ({ x, z: 0, yaw: 0, t, y });
    expect(trackingBreak(at(0, 0), at(33, 0.05))).toBe(false);
    expect(trackingBreak(at(0, 0), at(33, 0.1))).toBe(false);
    expect(trackingBreak(at(0, 0), at(28, 0.19))).toBe(true);
    expect(trackingBreak(at(0, 0), at(37, 0.08, 0.75))).toBe(true);
    expect(trackingBreak(at(0, 0), at(200, 0.3))).toBe(false);
    expect(trackingBreak(at(0, 0), at(300, 2))).toBe(false);
    expect(trackingBreak(at(0, 0), at(2_600, 0))).toBe(true);
  });

  it('re-anchors on a silent jump of the camera frame and keeps the position and heading', () => {
    const tracker = new TrajectoryTracker(model());
    const pivot = view(stepAt(8), 0).pose;
    const [px, pz] = rotate([pivot.x, pivot.z], 0.4);
    const jump = { yaw: 0.4, tx: pivot.x + 0.2 - px, tz: pivot.z + 0.1 - pz, ty: 0 };
    const walk = steps();
    walk.forEach((at, i) => {
      const observation = view(at, i * 800);
      if (i === 9) tracker.step({ ...moved(jump, view(stepAt(8), 0)).pose, t: 8 * 800 + 30 });
      submit(tracker, i >= 9 ? moved(jump, observation) : observation);
    });
    expect(tracker.reanchors).toBe(1);
    const end = stepAt(walk.length - 1);
    const tracked = tracker.position(moved(jump, view(end, (walk.length - 1) * 800)).pose);
    if (!tracked || tracked.yaw === null) throw new Error('the walk keeps its position');
    expect(Math.hypot(tracked.x - end.x, tracked.z - end.z)).toBeLessThan(0.3);
    expect(Math.abs(angleDiff(tracked.yaw, 0))).toBeLessThan(0.12);
  }, 30_000);

  it('takes no views while the camera height runs away and starts over from such a reset', () => {
    const tracker = new TrajectoryTracker(model());
    const walk = steps();
    for (const [i, at] of walk.slice(0, 9).entries()) {
      const observation = view(at, i * 800);
      tracker.step({ ...observation.pose, y: 1.3 }, 0);
      tracker.observe(observation);
    }
    const pose = view(stepAt(9), 9 * 800).pose;
    expect(tracker.wantsDepth({ ...pose, y: 1.3, t: pose.t + 2_500 })).toBe(true);
    tracker.step({ ...pose, y: 2.2 }, 0);
    expect(tracker.steady).toBe(false);
    expect(tracker.wantsDepth({ ...pose, y: 2.2, t: pose.t + 3_000 })).toBe(false);
    tracker.reanchor();
    tracker.step({ ...pose, y: 2.0, t: pose.t + 400 }, 0);
    expect(tracker.reanchors).toBe(0);
    expect(tracker.takeWork()).toBeNull();
    expect(tracker.steady).toBe(true);
    expect(tracker.floor).toBeCloseTo(0.7);
  });

  it('follows the typical camera height and re-derives the floor after a reset', () => {
    const height = new CameraHeight();
    expect(height.check(0, 0.3, 0)).toBe(false);
    for (let t = 100; t < 6_000; t += 100)
      expect(height.check(t, 1.3 + (t % 300) / 3_000, 0)).toBe(true);
    expect(height.typical).toBeCloseTo(1.33, 1);
    expect(height.check(6_100, 1.95, 0)).toBe(false);
    expect(height.unsteadyAt(14_000)).toBe(true);
    expect(height.unsteadyAt(14_200)).toBe(false);
    height.reanchor();
    expect(height.check(20_000, 1.95, 0)).toBe(true);
    expect(height.floor).toBeCloseTo(1.95 - (height.typical ?? 0));
    expect(height.check(20_100, 1.9, -0.1)).toBe(true);
    expect(height.floor).toBe(-0.1);
  });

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
