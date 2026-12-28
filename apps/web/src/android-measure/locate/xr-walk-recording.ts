import type { PlanPoint } from './match';
import type { Recorder } from './recorder';
import type { TrackedPose, TrackingDecision, TrackingStatus } from './trajectory';
import type { TrajectoryInput } from './trajectory-fit';
import { separation } from './trajectory-views';
import { button } from './xr-overlay';

const SAMPLE_MS = 200;
const MAX_MARK_AGE_MS = 250;

export function recordWalk(recorder: Recorder, row: HTMLElement, marks = true) {
  let latest: { at: number; position: TrackedPose | null; xr?: PlanPoint } | null = null;
  let origin: PlanPoint | undefined;
  let motionRecorded = false;
  let lastSample = -Infinity;
  let lastStatus: TrackingStatus | undefined;
  let lastRoom: string | null | undefined;
  let lastReason: TrackedPose['roomReason'];
  let count = 0;
  const onMark = () => {
    if (!recorder.active) {
      mark.textContent = 'Recording stopped';
      return;
    }
    if (!latest || performance.now() - latest.at > MAX_MARK_AGE_MS) {
      mark.textContent = 'Wait for camera tracking';
      return;
    }
    recorder.line({
      kind: 'walk-mark',
      n: ++count,
      poseAt: recorder.since(latest.at),
      position: latest.position,
      ...(latest.xr && { xr: latest.xr }),
    });
    mark.textContent = `Mark phone position (${count} saved)`;
  };
  const mark = marks
    ? button(row, 'Mark phone position', onMark)
    : document.createElement('button');

  function sample(at: number, status: TrackingStatus, position: TrackedPose | null) {
    const room = position?.room;
    const reason = position?.roomReason;
    if (
      at - lastSample < SAMPLE_MS &&
      status === lastStatus &&
      room === lastRoom &&
      reason === lastReason
    )
      return;
    recorder.line({ kind: 'walk-pose', status, position });
    lastSample = at;
    lastStatus = status;
    lastRoom = room;
    lastReason = reason;
  }

  return {
    frame(at: number, status: TrackingStatus, position: TrackedPose | null, raw?: PlanPoint) {
      const xr = raw && { x: raw.x, z: raw.z };
      origin ??= xr;
      if (!motionRecorded && origin && xr && separation(origin, xr) > 0.25) {
        recorder.line({ kind: 'walk-motion' });
        motionRecorded = true;
      }
      latest = { at, position, ...(xr && { xr }) };
      sample(at, status, position);
    },
    reset() {
      latest = null;
      origin = undefined;
      sample(performance.now(), 'lost', null);
    },
    search(from: number, workerMs: number, input: TrajectoryInput, decision: TrackingDecision) {
      const adjustment = decision.adjustment;
      recorder.line({
        kind: 'walk-search',
        captured: recorder.since(decision.t),
        from: recorder.since(from),
        workerMs,
        global: input.global,
        views: input.views.length,
        best: decision.best ?? null,
        margin: decision.margin ?? null,
        status: decision.status,
        ...(adjustment && { adjustment: { ...adjustment, at: recorder.since(adjustment.at) } }),
        ...(decision.verification && { verification: decision.verification }),
      });
    },
  };
}
