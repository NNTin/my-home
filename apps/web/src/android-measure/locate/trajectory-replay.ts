import { toHome, type PlanTransform } from './frame';
import type { LocateMap } from './map';
import { depthSamplerOf, type Recording } from './recording';
import { TrajectoryTracker, type TrackedPose, type TrackingDecision } from './trajectory';
import { fitTrajectory } from './trajectory-fit';
import { trajectoryMap } from './trajectory-map';
import { observeDepth, separation, walkingPose, type WalkingPose } from './trajectory-views';

type WalkSample = { t: number; position: TrackedPose | null };

export interface TrajectoryReplay {
  decisions: TrackingDecision[];
  positions: WalkSample[];
  roomChanges: WalkSample[];
  maxFrameCorrectionM: number;
}

function roomChanged(previous: WalkSample | undefined, current: WalkSample) {
  return (
    !previous ||
    previous.position?.room !== current.position?.room ||
    previous.position?.roomReason !== current.position?.roomReason
  );
}

function correctionAt(
  previous: PlanTransform | null,
  current: PlanTransform | null,
  camera: WalkingPose,
) {
  if (!previous || !current) return 0;
  return separation(
    toHome(previous, camera.x, 0, camera.z),
    toHome(current, camera.x, 0, camera.z),
  );
}

export function replayTrajectory(recording: Recording, map: LocateMap): TrajectoryReplay {
  const model = trajectoryMap(map);
  if (!model) throw new Error('walking replay needs the room and doorway model, use --map current');
  const tracker = new TrajectoryTracker(model);
  const decisions: TrackingDecision[] = [];
  const positions: TrajectoryReplay['positions'] = [];
  const roomChanges: WalkSample[] = [];
  let end: WalkSample | undefined;
  let previousPlan: PlanTransform | null = null;
  let maxFrameCorrectionM = 0;
  function takeFrame(pose: WalkingPose) {
    tracker.step(pose);
    end = { t: pose.t, position: tracker.position(pose) };
    const plan = end.position ? tracker.plan : null;
    maxFrameCorrectionM = Math.max(maxFrameCorrectionM, correctionAt(previousPlan, plan, pose));
    previousPlan = plan;
    if (roomChanged(roomChanges.at(-1), end)) roomChanges.push(end);
    if (pose.t - (positions.at(-1)?.t ?? -Infinity) >= 1_000) positions.push(end);
  }
  for (const line of recording.lines) {
    if (line.kind === 'reset') {
      tracker.reset();
      previousPlan = null;
    } else if (line.kind === 'frame') {
      const pose = walkingPose(line.pose, line.t);
      if (pose) takeFrame(pose);
    } else if (line.kind === 'depth') {
      const pose = walkingPose(line.view, line.t);
      if (!pose || !tracker.wantsDepth(pose)) continue;
      const view = observeDepth(
        pose,
        depthSamplerOf(line),
        line.projection,
        line.view,
        line.floorX,
      );
      if (!view) continue;
      tracker.observe(view);
      const work = tracker.takeWork();
      if (work) decisions.push(tracker.complete(work, fitTrajectory(model, work.input)));
    }
  }
  if (end && end.t > (positions.at(-1)?.t ?? 0)) positions.push(end);
  return { decisions, positions, roomChanges, maxFrameCorrectionM };
}

const seconds = (t: number) => (t / 1000).toFixed(1);
const value = (score: number | undefined) => score?.toFixed(3) ?? '–';

export function trajectoryMarkdown(replay: TrajectoryReplay): string {
  const first = replay.decisions.find(({ position }) => position);
  return [
    '## Walking trajectory replay',
    '',
    first
      ? `First published position at ${seconds(first.t)} s, ${first.position?.room ?? 'room uncertain'}.`
      : 'Waiting for a verified position throughout the recording.',
    `Largest between-frame alignment correction during continuous tracking ${replay.maxFrameCorrectionM.toFixed(3)} m.`,
    '',
    '| Time | Decision | Room | Score | Position margin |',
    '| --- | --- | --- | --- | --- |',
    ...replay.decisions.map(
      (row) =>
        `| ${seconds(row.t)} s | ${row.status} | ${row.position?.room ?? '–'} | ${value(row.best?.score)} | ${value(row.margin)} |`,
    ),
    '',
    '| Time | Room change | Reason |',
    '| --- | --- | --- |',
    ...replay.roomChanges.map(
      ({ t, position }) =>
        `| ${seconds(t)} s | ${position?.room ?? '–'} | ${position?.roomReason ?? '–'} |`,
    ),
    '',
    '| Time | Room | X (m) | Z (m) | Heading (°) |',
    '| --- | --- | --- | --- | --- |',
    ...replay.positions.map(
      ({ t, position }) =>
        `| ${seconds(t)} s | ${position?.room ?? '–'} | ${position?.x.toFixed(2) ?? '–'} | ${position?.z.toFixed(2) ?? '–'} | ${position?.yaw == null ? '–' : ((position.yaw * 180) / Math.PI).toFixed(0)} |`,
    ),
  ].join('\n');
}
