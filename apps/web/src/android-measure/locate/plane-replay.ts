import { pointInPolygon, type HomeModel } from '@my-home/shared';
import type { PlanTransform } from './frame';
import {
  planeSpans,
  planesMarkdown,
  planeTracks,
  readPlanes,
  type PlaneEvent,
  type Sight,
} from './plane-spans';
import type { Recording, RecordingLine } from './recording';
import { featuresOf } from './walk-evidence-features';

type Frame = Extract<RecordingLine, { kind: 'frame' }>;

function sights(lines: readonly RecordingLine[]) {
  const frames = lines.filter((line): line is Frame => line.kind === 'frame');
  return (t: number): Sight | null => {
    let seen: Frame | undefined;
    let plan: PlanTransform | null = null;
    for (const frame of frames) {
      if (frame.t > t && seen) break;
      seen = frame;
      plan = frame.plan ?? plan;
    }
    if (!seen) return null;
    plan ??= frames.find((frame) => frame.plan)?.plan ?? null;
    return { plan, camera: [seen.pose[12] ?? 0, seen.pose[13] ?? 0, seen.pose[14] ?? 0] };
  };
}

export function planesReport({ header, lines }: Recording, home: HomeModel): string {
  const levelId = header.start.figure.levelId ?? '';
  const faces = featuresOf(home, levelId);
  const rooms = home.rooms
    .filter((room) => room.levelId === levelId)
    .map((room) => ({
      name: room.name,
      outline: room.outline.map((p): [number, number] => [p.x.value, p.z.value]),
    }));
  const events = lines.filter(
    (line): line is PlaneEvent => line.kind === 'plane' || line.kind === 'plane-gone',
  );
  const readings = readPlanes(planeTracks(events), faces, sights(lines));
  const spans = planeSpans(
    readings,
    faces,
    ({ x, z }) => rooms.find((room) => pointInPolygon([x, z], room.outline))?.name ?? null,
  );
  return planesMarkdown(readings, spans);
}
