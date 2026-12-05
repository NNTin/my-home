import type { LocateMap } from './map';
import { depthSamplerOf, type Recording } from './recording';
import { TrajectoryTracker, type TrackedPose, type TrackingDecision } from './trajectory';
import { fitTrajectory } from './trajectory-fit';
import { trajectoryMap } from './trajectory-map';
import { observeDepth, walkingPose, type WalkingPose } from './trajectory-views';

export interface TrajectoryReplay {
  decisions: TrackingDecision[];
  positions: { t: number; position: TrackedPose | null }[];
}

export function replayTrajectory(recording: Recording, map: LocateMap): TrajectoryReplay {
  const model = trajectoryMap(map);
  if (!model) throw new Error('walking replay needs the room and doorway model, use --map current');
  const tracker = new TrajectoryTracker(model);
  const decisions: TrackingDecision[] = [];
  const positions: TrajectoryReplay['positions'] = [];
  let latest: WalkingPose | null = null;
  for (const line of recording.lines) {
    if (line.kind === 'reset') {
      tracker.reset();
      latest = null;
    } else if (line.kind === 'frame') {
      latest = walkingPose(line.pose, line.t);
      if (!latest) continue;
      tracker.step(latest);
      if (latest.t - (positions.at(-1)?.t ?? -Infinity) >= 1_000)
        positions.push({ t: latest.t, position: tracker.position(latest) });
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
  if (latest && latest.t > (positions.at(-1)?.t ?? 0))
    positions.push({ t: latest.t, position: tracker.position(latest) });
  return { decisions, positions };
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
    '',
    '| Time | Decision | Room | Score | Position margin |',
    '| --- | --- | --- | --- | --- |',
    ...replay.decisions.map(
      (row) =>
        `| ${seconds(row.t)} s | ${row.status} | ${row.position?.room ?? '–'} | ${value(row.best?.score)} | ${value(row.margin)} |`,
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
