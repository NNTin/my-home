import { priorFrom, toHome, type PlanTransform } from './frame';
import type { LocateMap } from './map';
import { depthSamplerOf, type Recording, type RecordingLine } from './recording';
import {
  TrajectoryTracker,
  type TrackedPose,
  type TrackingDecision,
  type Work,
} from './trajectory';
import { fitTrajectory, type TrajectoryFit } from './trajectory-fit';
import { trajectoryMap, type TrajectoryMap } from './trajectory-map';
import { observeDepth, separation, walkingPose, type WalkingPose } from './trajectory-views';

export type DepthLine = Extract<RecordingLine, { kind: 'depth' }>;
type WalkSample = { t: number; position: TrackedPose | null };

export interface ReplayDecision extends TrackingDecision {
  computeMs: number;
}

export interface TrajectoryReplay {
  decisions: ReplayDecision[];
  reanchors: number;
  hint: boolean;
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

function requireModel(map: LocateMap): TrajectoryMap {
  const model = trajectoryMap(map);
  if (!model) throw new Error('walking replay needs the room and doorway model, use --map current');
  return model;
}

export interface TrajectoryOptions {
  hint?: boolean;
  search?: (work: Work, fits: readonly TrajectoryFit[]) => void;
  depth?: (line: DepthLine, plan: PlanTransform | null) => void;
  frame?: (raw: WalkingPose, position: TrackedPose | null, checked: boolean) => void;
  reset?: (t: number) => void;
}

export function replayTrajectory(
  recording: Recording,
  map: LocateMap,
  { hint = true, search, depth, reset, frame }: TrajectoryOptions = {},
): TrajectoryReplay {
  const model = requireModel(map);
  const tracker = new TrajectoryTracker(model);
  const decisions: ReplayDecision[] = [];
  const figure = recording.header.start.figure;
  let latest: WalkingPose | null = null;
  const lastPose = (): WalkingPose | null => latest;
  let hinted = false;
  let anchors = 0;
  const positions: TrajectoryReplay['positions'] = [];
  const roomChanges: WalkSample[] = [];
  let end: WalkSample | undefined;
  let previousPlan: PlanTransform | null = null;
  let maxFrameCorrectionM = 0;
  let floorY: number | undefined;
  function takeFrame(pose: WalkingPose) {
    tracker.step(pose, floorY);
    latest = pose;
    end = { t: pose.t, position: tracker.position(pose) };
    frame?.(pose, end.position, tracker.plan !== null && tracker.steady);
    const plan = end.position ? tracker.plan : null;
    if (tracker.reanchors !== anchors) {
      anchors = tracker.reanchors;
      previousPlan = null;
    }
    maxFrameCorrectionM = Math.max(maxFrameCorrectionM, correctionAt(previousPlan, plan, pose));
    previousPlan = plan;
    if (roomChanged(roomChanges.at(-1), end)) roomChanges.push(end);
    if (pose.t - (positions.at(-1)?.t ?? -Infinity) >= 1_000) positions.push(end);
  }
  function takeFloor(floorX: number) {
    floorY = floorX;
    const at = lastPose();
    if (!hint || hinted || !at) return;
    const camera = { x: at.x, z: at.z, forwardX: -Math.sin(at.yaw), forwardZ: -Math.cos(at.yaw) };
    tracker.setHint(priorFrom(figure, camera, floorX), at);
    hinted = true;
  }
  function takeDepth(line: DepthLine) {
    depth?.(line, tracker.plan);
    const pose = walkingPose(line.view, line.t);
    if (!pose || !tracker.wantsDepth(pose)) return;
    const sampler = depthSamplerOf(line);
    const floor = tracker.floor ?? line.floorX;
    const view = observeDepth(pose, sampler, line.projection, line.view, floor);
    if (!view) return;
    tracker.observe(view);
    const work = tracker.takeWork();
    if (!work) return;
    const from = performance.now();
    const fits = fitTrajectory(model, work.input);
    const computeMs = performance.now() - from;
    search?.(work, fits);
    decisions.push({ ...tracker.complete(work, fits), computeMs });
  }
  for (const line of recording.lines) {
    if (line.kind === 'reset') {
      tracker.reanchor();
      reset?.(line.t);
    } else if (line.kind === 'floor') takeFloor(line.floorX);
    else if (line.kind === 'depth') takeDepth(line);
    else if (line.kind === 'frame') {
      const pose = walkingPose(line.pose, line.t);
      if (pose) takeFrame(pose);
    }
  }
  if (end && end.t > (positions.at(-1)?.t ?? 0)) positions.push(end);
  return {
    decisions,
    positions,
    roomChanges,
    maxFrameCorrectionM,
    reanchors: tracker.reanchors,
    hint: hinted,
  };
}

const seconds = (t: number) => (t / 1000).toFixed(1);
const value = (score: number | undefined) => score?.toFixed(3) ?? '–';
const corrected = ({ adjustment }: ReplayDecision) =>
  adjustment ? `${adjustment.distanceM.toFixed(2)} m, ${adjustment.turnDeg.toFixed(1)}°` : '–';

export function trajectoryMarkdown(replay: TrajectoryReplay): string {
  const first = replay.decisions.find(({ position }) => position && position.status !== 'start');
  const started = replay.positions.find(({ position }) => position?.status === 'start');
  return [
    '## Walking trajectory replay',
    '',
    first
      ? `First published position at ${seconds(first.t)} s, ${first.position?.room ?? 'room uncertain'}.`
      : 'Waiting for a verified position throughout the recording.',
    ...(started
      ? [
          `From the walk-mode start at ${seconds(started.t)} s, ${started.position?.room ?? 'room uncertain'}.`,
        ]
      : []),
    `Largest between-frame alignment correction during continuous tracking ${replay.maxFrameCorrectionM.toFixed(3)} m.`,
    '',
    '| Time | Decision | Room | Score | Position margin | Correction | Verification |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    ...replay.decisions.map(
      (row) =>
        `| ${seconds(row.t)} s | ${row.status} | ${row.position?.room ?? '–'} | ${value(row.best?.score)} | ${value(row.margin)} | ${corrected(row)} | ${row.verification ?? '–'} |`,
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
