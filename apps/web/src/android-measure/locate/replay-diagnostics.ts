import { toHome, type PlanTransform } from './frame';
import type { LocateMap } from './map';
import { INLIER_M, type PlanPoint } from './match';
import type { Recording } from './recording';
import {
  replayLocate,
  replaySegments,
  type ReplayEvidence,
  type ReplayOptions,
  type ReplayResult,
} from './replay';
import {
  fitPoints,
  hasCrossingSupport,
  isOffset,
  residuals,
  type ObservedPoint,
  type Residual,
} from './replay-residuals';

const REPEAT_SPREAD_M = 0.08;

export interface WindowDiagnostic {
  evidence: ReplayEvidence;
  points: ObservedPoint[];
  surfaces: Residual[];
  resets: number;
  limitation: string | null;
}

interface Repeat {
  surface: Residual;
  windows: number[];
  min: number;
  max: number;
}

export interface ReplayDiagnostics {
  map: LocateMap;
  result: ReplayResult;
  windows: WindowDiagnostic[];
  repeats: Repeat[];
  resets: { t: number; transformed: boolean }[];
  taps: (PlanPoint & { t: number })[];
}

function diagnoseWindow(
  evidence: ReplayEvidence,
  map: LocateMap,
  result: ReplayResult,
  scoredMin: number | undefined,
  resets: ReplayDiagnostics['resets'],
  levelId: string | undefined,
): WindowDiagnostic {
  const { row, correction } = evidence;
  const points = fitPoints(
    evidence.points,
    replaySegments(map, scoredMin),
    correction,
    result.params.scoring.zero,
    levelId,
  );
  const surfaces = residuals(points);
  const during = resets.filter(({ t }) => t >= row.from && t <= row.to).length;
  let limitation: string | null = null;
  if (during > 0) limitation = 'tracking reset in this window';
  else if (row.outcome === 'position only') limitation = 'position found, heading ambiguous';
  else if (row.outcome === 'small margin') limitation = 'competing poses fit these observations';
  else if (row.outcome !== 'accepted') limitation = row.outcome;
  else if (
    evidence.best !== null &&
    evidence.rival !== null &&
    evidence.best - evidence.rival < result.params.fixMargin
  )
    limitation = 'competing poses fit these observations';
  else if (!hasCrossingSupport(surfaces)) limitation = 'limited coverage across wall directions';
  return { evidence, points, surfaces, resets: during, limitation };
}

function repeatedOffsets(windows: readonly WindowDiagnostic[]): Repeat[] {
  const bySurface = new Map<number, (Residual & { window: number; end: number })[]>();
  for (const [index, window] of windows.entries()) {
    if (window.limitation) continue;
    for (const surface of window.surfaces) {
      if (!surface.supported) continue;
      const entries = bySurface.get(surface.index) ?? [];
      const { from, to } = window.evidence.row;
      if (from <= (entries.at(-1)?.end ?? -Infinity)) continue;
      entries.push({ ...surface, window: index + 1, end: to });
      bySurface.set(surface.index, entries);
    }
  }
  return [...bySurface.values()].flatMap((entries) => {
    const [surface, second] = entries;
    if (!surface || !second || !entries.every(isOffset)) return [];
    const min = Math.min(...entries.map(({ offset }) => offset));
    const max = Math.max(...entries.map(({ offset }) => offset));
    if (min * max <= 0 || max - min > REPEAT_SPREAD_M) return [];
    return [{ surface, windows: entries.map(({ window }) => window), min, max }];
  });
}

function recordedTaps(recording: Recording): ReplayDiagnostics['taps'] {
  const taps: ReplayDiagnostics['taps'] = [];
  let plan: PlanTransform | null = null;
  for (const line of recording.lines) {
    if (line.kind === 'frame') plan = line.plan;
    if (line.kind === 'reset') plan = null;
    if (line.kind === 'tap' && plan) {
      const { x, y, z } = line.point;
      taps.push({ ...toHome(plan, x, y, z), t: line.t });
    }
  }
  return taps;
}

export function diagnoseReplay(
  recording: Recording,
  options: Omit<ReplayOptions, 'observe'>,
): ReplayDiagnostics {
  const evidence: ReplayEvidence[] = [];
  const map = options.map ?? recording.header.map;
  const result = replayLocate(recording, {
    ...options,
    observe: (window) => evidence.push(window),
  });
  const resets = recording.lines.flatMap((line) =>
    line.kind === 'reset' ? [{ t: line.t, transformed: line.transform !== null }] : [],
  );
  const { levelId } = recording.header.start.figure;
  const windows = evidence.map((window) =>
    diagnoseWindow(window, map, result, options.overrides?.scoredMinM, resets, levelId),
  );
  return {
    map,
    result,
    windows,
    resets,
    taps: recordedTaps(recording),
    repeats: repeatedOffsets(windows),
  };
}

export function closePoints(window: WindowDiagnostic): number {
  return window.points.filter(({ match }) => match && Math.abs(match.offset) < INLIER_M).length;
}
