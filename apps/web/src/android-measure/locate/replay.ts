import { distanceField, type DistanceField } from './field';
import {
  between,
  corrected,
  headingOf,
  toHome,
  type Correction,
  type PlanTransform,
} from './frame';
import { scoredSegments, type LocateMap, type Segment } from './map';
import { distinctRival, runToEnd, sample, type Candidate, type PlanPoint } from './match';
import { DEFAULT_PARAMS, withOverrides, type LocateParams } from './params';
import { addPoints, checkSearch, judgeCheck, planPointsFrom } from './pipeline';
import { firstFix, recoveryFor, type Recovery } from './recovery';
import { depthSamplerOf, type Recording, type RecordingLine } from './recording';
import { addSweep, sweepPoints, type RayPoint, type Sweep } from './sweep';

const DEG = 180 / Math.PI;

type DepthLine = Extract<RecordingLine, { kind: 'depth' }>;

interface ReplayWindow {
  kind: 'attempt' | 'check';
  from: number;
  to: number;
  wide: boolean;
  recorded: string | null;
}

export interface ReplayOptions {
  overrides?: Readonly<Record<string, number>>;
  map?: LocateMap;
  free?: boolean;
  recover?: boolean;
  observe?: (window: ReplayEvidence) => void;
}

export interface ReplayPoint extends PlanPoint {
  origin?: PlanPoint;
}

export interface ReplayPose extends PlanPoint {
  yaw: number;
}

export interface ReplayEvidence {
  row: ReplayRow;
  points: readonly ReplayPoint[];
  correction: Correction | null;
  before: ReplayPose | null;
  after: ReplayPose | null;
  rivalPose: ReplayPose | null;
  best: number | null;
  rival: number | null;
  rivalMoveCm: number | null;
  rivalTurnDeg: number | null;
}

export interface ReplayRow {
  kind: 'attempt' | 'check';
  from: number;
  to: number;
  frames: number;
  points: number;
  share: number | null;
  strict: number | null;
  margin: number | null;
  positionMargin?: number;
  moveCm: number | null;
  turnDeg: number | null;
  outcome: string;
  recorded: string | null;
}

export interface ReplayResult {
  params: LocateParams;
  rows: ReplayRow[];
  summary: {
    attempts: number;
    accepted: number;
    bestShare: number | null;
    bestMargin: number | null;
    scatterCm: number | null;
  };
}

export function replaySegments(map: LocateMap, min?: number): readonly Segment[] {
  return min === undefined ? map.scored : scoredSegments(map.segments, min);
}

const depthLines = (recording: Recording) =>
  recording.lines.filter((line): line is DepthLine => line.kind === 'depth');

function pointsOf(lines: readonly DepthLine[], params: LocateParams, withOrigins: boolean) {
  const buffer = new Map<string, ReplayPoint>();
  for (const line of lines) {
    const points = planPointsFrom(
      depthSamplerOf(line),
      line.projection,
      line.view,
      line.floorX,
      line.plan,
      params,
    );
    const origin = withOrigins ? poseOf(line, line.plan) : undefined;
    addPoints(buffer, origin ? points.map((point) => ({ ...point, origin })) : points, params);
  }
  return sample([...buffer.values()], params.mostPoints);
}

function sweepOf(lines: readonly DepthLine[], params: LocateParams): RayPoint[] {
  const sweep: Sweep = new Map();
  for (const line of lines) {
    const points = planPointsFrom(
      depthSamplerOf(line),
      line.projection,
      line.view,
      line.floorX,
      line.plan,
      params,
    );
    addSweep(sweep, points, line.view, line.plan, params);
  }
  return sweepPoints(sweep, params.mostPoints);
}

function cameraOf(line: DepthLine) {
  const { 8: backX, 10: backZ, 12: x, 13: y, 14: z } = line.view;
  if (
    backX === undefined ||
    backZ === undefined ||
    x === undefined ||
    y === undefined ||
    z === undefined
  )
    throw new Error('incomplete depth frame pose');
  return { x, y, z, yaw: headingOf(-backX, -backZ) };
}

function poseOf(line: DepthLine, plan: PlanTransform): ReplayPose {
  const camera = cameraOf(line);
  const { x, z } = toHome(plan, camera.x, camera.y, camera.z);
  return { x, z, yaw: camera.yaw + plan.yaw };
}

function moved(line: DepthLine | undefined, refined: Parameters<typeof corrected>[1] | null) {
  if (!refined || !line) return { moveCm: null, turnDeg: null };
  const { x, z } = cameraOf(line);
  const shift = between(line.plan, corrected(line.plan, refined), x, z);
  return { moveCm: shift.moveM * 100, turnDeg: shift.turnRad * DEG };
}

function recordedWindows(lines: readonly RecordingLine[]): ReplayWindow[] {
  return lines.flatMap((line) => {
    if (line.kind !== 'attempt' && line.kind !== 'check') return [];
    return [
      {
        kind: line.kind,
        from: line.from,
        to: line.to,
        wide: line.kind === 'attempt' || line.wide,
        recorded: line.outcome,
      },
    ];
  });
}

function judgeWindow(
  window: ReplayWindow,
  field: DistanceField,
  segments: readonly Segment[],
  points: readonly PlanPoint[],
  params: LocateParams,
  recovery: Recovery | undefined,
  rays: readonly RayPoint[],
) {
  if (window.kind === 'attempt')
    return runToEnd(firstFix(field, segments, points, params, recovery, rays));
  const candidates = runToEnd(checkSearch(field, segments, points, window.wide, params));
  const searchWindow = window.wide ? params.fixWindow : params.checkWindow;
  return {
    ...judgeCheck(field, segments, points, candidates, searchWindow, params),
    candidates,
    strict: null,
    margin: null,
    positionMargin: undefined,
  };
}

function observeWindow(
  observe: NonNullable<ReplayOptions['observe']>,
  row: ReplayRow,
  points: readonly ReplayPoint[],
  last: DepthLine | undefined,
  correction: Correction | null,
  candidates: readonly Candidate[],
  params: LocateParams,
) {
  const best = candidates[0];
  const rival = distinctRival(candidates, params.distinctM, params.distinctRad);
  const camera = last ? cameraOf(last) : null;
  const rivalPlan = last && rival ? corrected(last.plan, rival) : null;
  const rivalShift =
    last && best && camera && rivalPlan
      ? between(corrected(last.plan, best), rivalPlan, camera.x, camera.z)
      : null;
  observe({
    row,
    points,
    correction,
    before: last ? poseOf(last, last.plan) : null,
    after: last && correction ? poseOf(last, corrected(last.plan, correction)) : null,
    rivalPose: last && rivalPlan ? poseOf(last, rivalPlan) : null,
    best: best?.share ?? null,
    rival: rival?.share ?? null,
    rivalMoveCm: rivalShift ? rivalShift.moveM * 100 : null,
    rivalTurnDeg: rivalShift ? rivalShift.turnRad * DEG : null,
  });
}

function replayWindow(
  window: ReplayWindow,
  lines: readonly DepthLine[],
  field: DistanceField,
  segments: readonly Segment[],
  params: LocateParams,
  observe: ReplayOptions['observe'],
  recovery: Recovery | undefined,
): ReplayRow {
  const last = lines.at(-1);
  const rays = recovery && window.kind === 'attempt' ? sweepOf(lines, params) : undefined;
  const points = rays ?? pointsOf(lines, params, observe !== undefined);
  const min = window.kind === 'attempt' ? params.fixMinPoints : params.fixMinPoints / 3;
  const judged =
    last && points.length >= min
      ? judgeWindow(window, field, segments, points, params, recovery, rays ?? [])
      : null;
  const correction = judged?.refined ?? null;
  const row: ReplayRow = {
    kind: window.kind,
    from: window.from,
    to: window.to,
    frames: lines.length,
    points: points.length,
    recorded: window.recorded,
    share: correction && judged ? judged.share : null,
    strict: judged?.strict ?? null,
    margin: judged?.margin ?? null,
    ...(judged?.positionMargin === undefined ? {} : { positionMargin: judged.positionMargin }),
    ...moved(last, correction),
    outcome: judged?.outcome ?? 'few wall points',
  };
  if (observe)
    observeWindow(observe, row, points, last, correction, judged?.candidates ?? [], params);
  return row;
}

export function replayLocate(recording: Recording, options: ReplayOptions = {}): ReplayResult {
  const params = withOverrides(
    { ...DEFAULT_PARAMS, ...recording.header.params },
    options.overrides ?? {},
  );
  const searchSteps = [params.fixWindow, params.fineWindow, params.checkWindow].flatMap(
    ({ step, turnStep }) => [step, turnStep],
  );
  if ([...searchSteps, params.sampleStep, params.fixCollectMs].some((step) => step <= 0))
    throw new Error('replay sampling intervals and search steps must be positive');
  const map = options.map ?? recording.header.map;
  const recovery = options.recover || recording.header.map.recovery ? recoveryFor(map) : undefined;
  if (options.recover && !recovery)
    throw new Error('floor-wide recovery needs room geometry, use --map current');
  const segments = replaySegments(map, options.overrides?.scoredMinM);
  const field = distanceField(segments);
  const depth = depthLines(recording);
  const windows = options.free ? freeWindows(depth, params) : recordedWindows(recording.lines);
  const rows = windows.map((window) => {
    const used = window.kind === 'attempt' ? 'fix' : 'check';
    const lines = depth.filter(
      (line) => line.t >= window.from && line.t <= window.to && (options.free || line.use === used),
    );
    return replayWindow(window, lines, field, segments, params, options.observe, recovery);
  });
  const attempts = rows.filter((row) => row.kind === 'attempt');
  const shares = attempts.flatMap((row) => (row.share === null ? [] : [row.share]));
  const margins = attempts.flatMap((row) => (row.margin === null ? [] : [row.margin]));
  const moves = attempts.flatMap((row) => (row.moveCm === null ? [] : [row.moveCm]));
  return {
    params,
    rows,
    summary: {
      attempts: attempts.length,
      accepted: attempts.filter((row) => row.outcome === 'accepted').length,
      bestShare: shares.length ? Math.max(...shares) : null,
      bestMargin: margins.length ? Math.max(...margins) : null,
      scatterCm: moves.length ? Math.max(...moves) - Math.min(...moves) : null,
    },
  };
}

function freeWindows(depth: readonly DepthLine[], params: LocateParams): ReplayWindow[] {
  const first = depth[0]?.t;
  const last = depth.at(-1)?.t;
  if (first === undefined || last === undefined) return [];
  const windows: ReplayWindow[] = [];
  for (let from = first; from <= last; from += params.fixCollectMs)
    windows.push({
      kind: 'attempt' as const,
      from,
      to: from + params.fixCollectMs,
      wide: true,
      recorded: null,
    });
  return windows;
}

const pct = (value: number | null) => (value === null ? '–' : `${Math.round(value * 100)} %`);
const num = (value: number | null, unit: string) =>
  value === null ? '–' : `${value.toFixed(1)} ${unit}`;

export function replayMarkdown(result: ReplayResult): string {
  const { summary } = result;
  const positions = result.rows.filter((row) => row.outcome === 'position only').length;
  return [
    '| # | Kind | Window | Depth frames | Points | Tolerant / strict | Margin | Best pose moves the start | Outcome | On the phone |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...result.rows.map(
      (row, index) =>
        `| ${index + 1} | ${row.kind} | ${(row.from / 1000).toFixed(1)}–${(row.to / 1000).toFixed(1)} s | ${row.frames} | ${row.points} | ${pct(row.share)} / ${pct(row.strict)} | ${pct(row.margin)} | ${num(row.moveCm, 'cm')}, ${num(row.turnDeg, '°')} | ${row.outcome} | ${row.recorded ?? '–'} |`,
    ),
    '',
    `- attempts ${summary.attempts}, accepted ${summary.accepted}; best tolerant share ${pct(summary.bestShare)}, best margin ${pct(summary.bestMargin)}; best poses scatter over ${num(summary.scatterCm, 'cm')}`,
    ...(positions ? [`- position found with uncertain heading in ${positions} windows`] : []),
  ].join('\n');
}
