import { distanceField } from './field';
import { between, corrected, type PlanTransform } from './frame';
import type { LocateMap } from './map';
import { runToEnd, sample, type PlanPoint } from './match';
import { DEFAULT_PARAMS, withOverrides, type LocateParams } from './params';
import {
  addPoints,
  checkSearch,
  fixSearch,
  judgeCheck,
  judgeFix,
  planPointsFrom,
  type PointBuffer,
} from './pipeline';
import { depthSamplerOf, type Recording, type RecordingLine } from './recording';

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

const depthLines = (recording: Recording) =>
  recording.lines.filter((line): line is DepthLine => line.kind === 'depth');

function pointsOf(lines: readonly DepthLine[], params: LocateParams): PlanPoint[] {
  const buffer: PointBuffer = new Map();
  for (const line of lines)
    addPoints(
      buffer,
      planPointsFrom(
        depthSamplerOf(line),
        line.projection,
        line.view,
        line.floorX,
        line.plan,
        params,
      ),
      params,
    );
  return sample([...buffer.values()], params.mostPoints);
}

function moved(
  plan: PlanTransform,
  line: DepthLine | undefined,
  refined: Parameters<typeof corrected>[1] | null,
) {
  if (!refined || !line) return { moveCm: null, turnDeg: null };
  const shift = between(plan, corrected(plan, refined), line.view[12]!, line.view[14]!);
  return { moveCm: shift.moveM * 100, turnDeg: shift.turnRad * DEG };
}

export function replayLocate(recording: Recording, options: ReplayOptions = {}): ReplayResult {
  const params = withOverrides(
    { ...DEFAULT_PARAMS, ...recording.header.params },
    options.overrides ?? {},
  );
  const map = options.map ?? recording.header.map;
  const field = distanceField(map.scored);
  const depth = depthLines(recording);
  const windows: ReplayWindow[] = options.free
    ? freeWindows(depth, params)
    : recording.lines.flatMap((line): ReplayWindow[] =>
        line.kind === 'attempt'
          ? [
              {
                kind: 'attempt' as const,
                from: line.from,
                to: line.to,
                wide: true,
                recorded: line.outcome,
              },
            ]
          : line.kind === 'check'
            ? [
                {
                  kind: 'check' as const,
                  from: line.from,
                  to: line.to,
                  wide: line.wide,
                  recorded: line.outcome,
                },
              ]
            : [],
      );
  const rows: ReplayRow[] = [];
  for (const window of windows) {
    const used = options.free ? null : window.kind === 'attempt' ? 'fix' : 'check';
    const lines = depth.filter(
      (line) =>
        line.t >= window.from && line.t <= window.to && (used === null || line.use === used),
    );
    const last = lines.at(-1);
    const points = pointsOf(lines, params);
    const base: Omit<ReplayRow, 'share' | 'strict' | 'margin' | 'moveCm' | 'turnDeg' | 'outcome'> =
      {
        kind: window.kind,
        from: window.from,
        to: window.to,
        frames: lines.length,
        points: points.length,
        recorded: window.recorded,
      };
    if (
      !last ||
      points.length < (window.kind === 'attempt' ? params.fixMinPoints : params.fixMinPoints / 3)
    ) {
      rows.push({
        ...base,
        share: null,
        strict: null,
        margin: null,
        moveCm: null,
        turnDeg: null,
        outcome: 'few wall points',
      });
      continue;
    }
    if (window.kind === 'attempt') {
      const judged = judgeFix(
        field,
        map.scored,
        points,
        runToEnd(fixSearch(field, map.scored, points, params)),
        params,
      );
      rows.push({
        ...base,
        share: judged.refined ? judged.share : null,
        strict: judged.strict,
        margin: judged.margin,
        ...moved(last.plan, last, judged.refined),
        outcome: judged.outcome,
      });
    } else {
      const candidates = runToEnd(checkSearch(field, map.scored, points, window.wide, params));
      const judged = judgeCheck(
        field,
        map.scored,
        points,
        candidates,
        window.wide ? params.fixWindow : params.checkWindow,
        params,
      );
      rows.push({
        ...base,
        share: judged.refined ? judged.share : null,
        strict: null,
        margin: null,
        ...moved(last.plan, last, judged.refined),
        outcome: judged.outcome,
      });
    }
  }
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
  return [
    '| # | Kind | Window | Depth frames | Points | Tolerant / strict | Margin | Best pose moves the start | Outcome | On the phone |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...result.rows.map(
      (row, index) =>
        `| ${index + 1} | ${row.kind} | ${(row.from / 1000).toFixed(1)}–${(row.to / 1000).toFixed(1)} s | ${row.frames} | ${row.points} | ${pct(row.share)} / ${pct(row.strict)} | ${pct(row.margin)} | ${num(row.moveCm, 'cm')}, ${num(row.turnDeg, '°')} | ${row.outcome} | ${row.recorded ?? '–'} |`,
    ),
    '',
    `- attempts ${summary.attempts}, accepted ${summary.accepted}; best tolerant share ${pct(summary.bestShare)}, best margin ${pct(summary.bestMargin)}; best poses scatter over ${num(summary.scatterCm, 'cm')}`,
  ].join('\n');
}
