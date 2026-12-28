import type { DiagnosticsMeta } from '@my-home/shared/diagnostics';
import type { CorrectionLine, PerfLine, ShownLine } from '@my-home/shared/locate';
import { quantile } from '../hands/stats';
import type { Recording, RecordingLine } from './recording';

type Timed<T> = T & { t: number };

const spread = (values: readonly number[], digits = 0) => {
  if (values.length === 0) return 'none';
  const f = (v: number | null) => (v ?? 0).toFixed(digits);
  return `median ${f(quantile(values, 0.5))}, p95 ${f(quantile(values, 0.95))}, max ${f(Math.max(...values))}`;
};

const linesOf = <K extends RecordingLine['kind']>(recording: Recording, kind: K) =>
  recording.lines.filter((line): line is Extract<RecordingLine, { kind: K }> => line.kind === kind);

export interface DiagnosticsDigest {
  seconds: number;
  frames: number[];
  dropped: number;
  longTasks: number;
  longTaskMs: number;
  viewerFrames: number[];
  pageFrames: number[];
  overlayChanges: number[];
  thermal: string[];
  corrections: Timed<CorrectionLine>[];
  worstSeconds: Timed<PerfLine>[];
  views: ViewDigest;
}

export interface ViewDigest {
  changes: number;
  flickers: number;
  frames: Record<ShownLine['view'], number>;
}

export const FLICKER_FRAMES = 3;

export function viewDigest(shown: readonly ShownLine[]): ViewDigest {
  const frames = { home: 0, shapes: 0, camera: 0 };
  let flickers = 0;
  shown.forEach((line, i) => {
    const before = shown[i - 1];
    if (!before) return;
    frames[before.view] += line.after;
    if (i > 1 && line.after <= FLICKER_FRAMES) flickers++;
  });
  return { changes: Math.max(0, shown.length - 1), flickers, frames };
}

export function digestDiagnostics(recording: Recording): DiagnosticsDigest {
  const perf = linesOf(recording, 'perf') as Timed<PerfLine>[];
  const thermal: string[] = [];
  for (const line of perf)
    if (line.thermal !== null && thermal.at(-1) !== line.thermal) thermal.push(line.thermal);
  return {
    seconds: perf.length,
    frames: perf.map((l) => l.frames),
    dropped: perf.reduce((sum, l) => sum + l.dropped, 0),
    longTasks: perf.reduce((sum, l) => sum + l.longTasks, 0),
    longTaskMs: perf.reduce((sum, l) => sum + l.longTaskMs, 0),
    viewerFrames: perf.map((l) => l.viewerFrames),
    pageFrames: perf.map((l) => l.pageFrames),
    overlayChanges: perf.map((l) => l.overlayChanges),
    thermal,
    corrections: linesOf(recording, 'correction'),
    worstSeconds: [...perf]
      .filter((l) => l.dropped > 0 || l.longTasks > 0)
      .sort((a, b) => b.dropped - a.dropped || b.longTaskMs - a.longTaskMs)
      .slice(0, 5),
    views: viewDigest(linesOf(recording, 'shown')),
  };
}

const s = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
const or = (value: string | number | null, missing: string) =>
  value === null ? missing : String(value);

function headLines(meta: DiagnosticsMeta): string[] {
  const { app, device, summary } = meta;
  const version = app
    ? `${app.versionName} (${app.versionCode}, ${app.environment})`
    : 'not in the app';
  const frameMs = summary.frameMs
    ? `median ${summary.frameMs.p50} ms, p95 ${summary.frameMs.p95} ms, max ${summary.frameMs.max} ms`
    : 'none';
  const first = summary.firstFixMs === null ? 'none' : s(summary.firstFixMs);
  return [
    `## Diagnostics: ${meta.kind}, ${meta.startedAt}, ${meta.seconds.toFixed(0)} s`,
    `- app ${version}; commit ${or(meta.commit, 'unknown')}; camera frames ${meta.frames ? 'sent' : 'not sent'}`,
    `- device: ${device.userAgent}; ${or(device.cores, '?')} cores, ${or(device.memoryGb, '?')} GB; screen ${device.screen.width} × ${device.screen.height} at ${device.screen.pixelRatio}`,
    `- AR frames ${summary.xrFrames}, dropped ${summary.dropped}; frame time ${frameMs}`,
    `- long tasks ${summary.longTasks} (${summary.longTaskMs} ms); first position ${first}; corrections ${summary.corrections}; hottest ${or(summary.thermal, 'unknown')}; ended by ${or(summary.endedBy, 'unknown')}; error ${or(summary.error, 'none')}`,
  ];
}

function secondLines(d: DiagnosticsDigest, last: PerfLine | undefined): string[] {
  const tier = last?.viewerTier
    ? ` (tier ${last.viewerTier}, pixel ratio ${or(last.viewerPixelRatio, '?')})`
    : '';
  const layer = last?.layer ? `${last.layer.width} × ${last.layer.height}` : 'unknown';
  const lines = [
    `### Each second (${d.seconds})`,
    `- AR frames a second: ${spread(d.frames)}; dropped ${d.dropped}; long tasks ${d.longTasks} (${d.longTaskMs} ms)`,
    `- the home viewer's own frames a second, under AR: ${spread(d.viewerFrames)}${tier}`,
    `- page frames a second: ${spread(d.pageFrames)}; changes of the DOM overlay a second: ${spread(d.overlayChanges)}`,
    `- AR layer ${layer}, device pixel ratio ${or(last?.pixelRatio ?? null, '?')}, heap ${or(last?.heapMb ?? null, '?')} MB; thermal ${d.thermal.join(' → ') || 'unknown'}`,
  ];
  const { views } = d;
  lines.push(
    `- the view shown: ${views.changes} changes, ${views.flickers} of them back within ${FLICKER_FRAMES} frames; frames of the home ${views.frames.home}, of the simple shapes ${views.frames.shapes}, of the camera ${views.frames.camera}`,
  );
  if (d.worstSeconds.length === 0) return lines;
  lines.push('', '| at | AR frames | dropped | long tasks | viewer frames | overlay changes |');
  lines.push('| -- | --------- | ------- | ---------- | ------------- | --------------- |');
  for (const l of d.worstSeconds)
    lines.push(
      `| ${s(l.t)} | ${l.frames} | ${l.dropped} | ${l.longTasks} (${l.longTaskMs} ms) | ${l.viewerFrames} | ${l.overlayChanges} |`,
    );
  return lines;
}

function correctionLines(corrections: readonly Timed<CorrectionLine>[]): string[] {
  const lines = [`### Corrections (${corrections.length})`];
  if (corrections.length === 0) return lines;
  lines.push(
    `- moved ${spread(corrections.map((c) => c.moveM * 100))} cm; turned ${spread(
      corrections.map((c) => c.turnDeg),
      1,
    )}°`,
    '',
    '| at | source | thread | applied | moved | turned | confidence | margin | compute |',
    '| -- | ------ | ------ | ------- | ----- | ------ | ---------- | ------ | ------- |',
  );
  for (const c of corrections)
    lines.push(
      `| ${s(c.t)} | ${c.source} | ${c.thread} | ${c.applied} | ${(c.moveM * 100).toFixed(0)} cm | ${c.turnDeg.toFixed(1)}° | ${or(c.confidence, '–')} | ${or(c.margin, '–')} | ${c.computeMs === null ? '–' : `${c.computeMs} ms`} |`,
    );
  return lines;
}

export function diagnosticsMarkdown(recording: Recording, meta: DiagnosticsMeta): string {
  const d = digestDiagnostics(recording);
  const last = linesOf(recording, 'perf').at(-1);
  return [
    ...headLines(meta),
    '',
    ...secondLines(d, last),
    '',
    ...correctionLines(d.corrections),
  ].join('\n');
}
