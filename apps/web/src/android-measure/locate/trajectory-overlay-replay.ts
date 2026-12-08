import { toHome } from './frame';
import type { LocateMap } from './map';
import type { Recording } from './recording';
import { trajectoryOverlay, type OverlaySample, type OverlaySearch } from './trajectory-overlay';
import { replayTrajectory } from './trajectory-replay';

const SAMPLE_MS = 200;
const CANDIDATES = 6;

export function replayedOverlay(recording: Recording, map: LocateMap, title: string): string {
  const samples: OverlaySample[] = [];
  const pending: Omit<OverlaySearch, 'status' | 'verification'>[] = [];
  const replay = replayTrajectory(recording, map, {
    frame: (raw, position) => {
      if (raw.t - (samples.at(-1)?.t ?? -Infinity) < SAMPLE_MS) return;
      samples.push({
        t: raw.t,
        raw: { x: raw.x, z: raw.z, yaw: raw.yaw },
        position: position && {
          x: position.x,
          z: position.z,
          yaw: position.yaw,
          status: position.status,
          room: position.room,
        },
      });
    },
    search: ({ capture, input }, fits) =>
      pending.push({
        t: capture.t,
        floor: input.global,
        views: input.views.length,
        candidates: fits.slice(0, CANDIDATES).map(({ plan, score }) => {
          const at = toHome(plan, capture.x, 0, capture.z);
          return { x: at.x, z: at.z, yaw: capture.yaw + plan.yaw, score };
        }),
      }),
  });
  const searches = pending.map((search, i): OverlaySearch => {
    const decision = replay.decisions[i];
    return {
      ...search,
      status: decision?.status ?? 'pending',
      ...(decision?.verification && { verification: decision.verification }),
    };
  });
  const { figure } = recording.header.start;
  const { lines } = recording;
  return trajectoryOverlay({
    title,
    map,
    start: { x: figure.x, z: figure.z, yaw: figure.yaw },
    samples,
    searches,
    resets: lines.filter(({ kind }) => kind === 'reset').map(({ t }) => t),
    depth: lines.filter(({ kind }) => kind === 'depth').map(({ t }) => t),
    missing: lines.flatMap((line) =>
      line.kind === 'depth-missing' ? [{ t: line.t, reason: line.reason }] : [],
    ),
  });
}
