import type { Recorder } from './recorder';
import type { TrackedPose, TrackingDecision, TrackingStatus } from './trajectory';
import type { TrajectoryInput } from './trajectory-fit';
import { button } from './xr-overlay';

const SAMPLE_MS = 200;
const MAX_MARK_AGE_MS = 250;

export function recordWalk(recorder: Recorder, row: HTMLElement) {
  let latest: { at: number; position: TrackedPose | null } | null = null;
  let lastSample = -Infinity;
  let lastStatus: TrackingStatus | undefined;
  let lastRoom: string | null | undefined;
  let count = 0;
  const mark = button(row, 'Mark phone position', () => {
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
    });
    mark.textContent = `Mark phone position (${count} saved)`;
  });

  function sample(at: number, status: TrackingStatus, position: TrackedPose | null) {
    const room = position?.room;
    if (at - lastSample < SAMPLE_MS && status === lastStatus && room === lastRoom) return;
    recorder.line({ kind: 'walk-pose', status, position });
    lastSample = at;
    lastStatus = status;
    lastRoom = room;
  }

  return {
    frame(at: number, status: TrackingStatus, position: TrackedPose | null) {
      latest = { at, position };
      sample(at, status, position);
    },
    reset() {
      latest = null;
      sample(performance.now(), 'lost', null);
    },
    search(from: number, workerMs: number, input: TrajectoryInput, decision: TrackingDecision) {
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
      });
    },
  };
}
