import { rotate } from '@my-home/shared';
import { toHome, type PlanTransform } from './frame';
import type { PlanPoint } from './match';
import { wallPoints } from './points';
import { depthSamplerOf, type Recording, type RecordingLine } from './recording';
import { separation, trackingBreak, walkingPose, type WalkingPose } from './trajectory-views';

const MIN_MARK_SEPARATION_M = 1.5;
const MAX_ANCHOR_ERROR_M = 0.18;
const DEPTH_STEP_MS = 220;

type Depth = Extract<RecordingLine, { kind: 'depth' }>;
type Mark = Extract<RecordingLine, { kind: 'walk-mark' }>;

export interface MeasuredMark extends PlanPoint {
  n: number;
}

export interface ReferencePair {
  xr: PlanPoint;
  measured: PlanPoint;
}

export interface GeometryView {
  origin: PlanPoint;
  points: (PlanPoint & { height: number })[];
}

export interface AnchoredWalk {
  views: GeometryView[];
  sections: { marks: number; rmsM: number }[];
}

interface Section {
  frames: WalkingPose[];
  depth: Depth[];
  marks: Mark[];
}

const emptySection = (): Section => ({ frames: [], depth: [], marks: [] });

function sectionsOf({ lines }: Pick<Recording, 'lines'>) {
  const sections: Section[] = [];
  let section = emptySection();
  function end() {
    if (section.frames.length) sections.push(section);
    section = emptySection();
  }
  for (const line of lines) {
    if (line.kind === 'reset') end();
    if (line.kind === 'frame') {
      const pose = walkingPose(line.pose, line.t);
      if (!pose) continue;
      const previous = section.frames.at(-1);
      if (previous && trackingBreak(previous, pose)) end();
      section.frames.push(pose);
    }
    if (line.kind === 'depth') section.depth.push(line);
    if (line.kind === 'walk-mark') section.marks.push(line);
  }
  end();
  return sections;
}

function mean(points: PlanPoint[]): PlanPoint {
  return {
    x: points.reduce((sum, p) => sum + p.x, 0) / points.length,
    z: points.reduce((sum, p) => sum + p.z, 0) / points.length,
  };
}

export function markerAlignment(pairs: readonly ReferencePair[]) {
  if (
    !pairs.some((a) =>
      pairs.some(
        (b) =>
          separation(a.xr, b.xr) >= MIN_MARK_SEPARATION_M &&
          separation(a.measured, b.measured) >= MIN_MARK_SEPARATION_M,
      ),
    )
  )
    return null;
  const from = mean(pairs.map(({ xr }) => xr));
  const to = mean(pairs.map(({ measured }) => measured));
  let dot = 0;
  let cross = 0;
  for (const { xr, measured } of pairs) {
    const x = xr.x - from.x;
    const z = xr.z - from.z;
    const dx = measured.x - to.x;
    const dz = measured.z - to.z;
    dot += x * dx + z * dz;
    cross += z * dx - x * dz;
  }
  if (Math.hypot(dot, cross) < 1e-6) return null;
  const yaw = Math.atan2(cross, dot);
  const [x, z] = rotate([from.x, from.z], yaw);
  const plan = { yaw, tx: to.x - x, tz: to.z - z, ty: 0 };
  const errors = pairs.map(({ xr, measured }) => separation(toHome(plan, xr.x, 0, xr.z), measured));
  const rmsM = Math.sqrt(errors.reduce((sum, error) => sum + error ** 2, 0) / errors.length);
  return errors.every((error) => error <= MAX_ANCHOR_ERROR_M) ? { plan, rmsM } : null;
}

function sampleDepth(line: Depth, plan: PlanTransform): GeometryView | null {
  const pose = walkingPose(line.view, line.t);
  if (!pose) return null;
  const points = wallPoints(depthSamplerOf(line), line.projection, line.view, line.floorX, 4);
  return {
    origin: toHome(plan, pose.x, 0, pose.z),
    points: points.map(({ x, y, z }) => ({ ...toHome(plan, x, 0, z), height: y - line.floorX })),
  };
}

function alignedSection(section: Section, measured: Map<number, MeasuredMark>) {
  const matches = section.marks.flatMap((mark) => {
    const reference = measured.get(mark.n);
    const frame = section.frames.reduce<WalkingPose | undefined>((best, pose) => {
      const gap = Math.abs(pose.t - mark.poseAt);
      return gap <= 55 && (!best || gap < Math.abs(best.t - mark.poseAt)) ? pose : best;
    }, undefined);
    if (!reference || !frame) return [];
    return [{ xr: mark.xr ?? frame, measured: reference, t: mark.poseAt }];
  });
  const result = markerAlignment(matches);
  if (!result) return null;
  const from = Math.min(...matches.map(({ t }) => t));
  const to = Math.max(...matches.map(({ t }) => t));
  const views: GeometryView[] = [];
  let last = -Infinity;
  for (const line of section.depth) {
    if (line.t < from || line.t > to || line.t - last < DEPTH_STEP_MS) continue;
    const view = sampleDepth(line, result.plan);
    if (!view) continue;
    views.push(view);
    last = line.t;
  }
  return { views, marks: matches.length, rmsM: result.rmsM };
}

export function anchorWalk(
  recording: Pick<Recording, 'lines'>,
  marks: readonly MeasuredMark[],
): AnchoredWalk {
  const measured = new Map(marks.map((mark) => [mark.n, mark]));
  const aligned = sectionsOf(recording).flatMap(
    (section) => alignedSection(section, measured) ?? [],
  );
  return {
    views: aligned.flatMap(({ views }) => views),
    sections: aligned.map(({ marks, rmsM }) => ({ marks, rmsM })),
  };
}
