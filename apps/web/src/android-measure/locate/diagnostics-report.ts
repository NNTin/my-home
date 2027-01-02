import type { DiagnosticsMeta } from '@my-home/shared/diagnostics';
import type { CorrectionLine, PerfLine, ShownLine, ShownWhy } from '@my-home/shared/locate';
import { gpuTimes, gpuTimesAdded, noGpuTimes, type GpuTimes } from '../../quality/frameWork';
import { quantile } from '../hands/stats';
import type { Recording, RecordingLine } from './recording';

type Timed<T> = T & { t: number };

const spread = (values: readonly number[], digits = 0) => {
  if (values.length === 0) return 'none';
  const f = (v: number | null) => (v ?? 0).toFixed(digits);
  const most = values.reduce((top, v) => Math.max(top, v), -Infinity);
  return `median ${f(quantile(values, 0.5))}, p95 ${f(quantile(values, 0.95))}, max ${f(most)}`;
};

const linesOf = <K extends RecordingLine['kind']>(recording: Recording, kind: K) =>
  recording.lines.filter((line): line is Extract<RecordingLine, { kind: K }> => line.kind === kind);

export interface DiagnosticsDigest {
  seconds: number;
  frames: number[];
  dropped: number;
  longTasks: number;
  longTaskMs: number;
  late: number[];
  work: number[];
  busy: number[];
  viewerFrames: number[];
  viewerMs: number[];
  viewerBeautiful: number;
  arFrames: number[];
  arMs: number[];
  arOnGpu: number[];
  arOnGpuMost: number | null;
  viewerGpu: GpuTimes | null;
  arGpu: GpuTimes | null;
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
  fellBack: Partial<Record<ShownWhy, number>>;
  flickered: Partial<Record<ShownWhy, number>>;
}

export const FLICKER_FRAMES = 3;

const counted = (into: Partial<Record<ShownWhy, number>>, why: ShownWhy) => {
  into[why] = (into[why] ?? 0) + 1;
};

export function viewDigest(shown: readonly ShownLine[]): ViewDigest {
  const frames = { home: 0, shapes: 0, camera: 0 };
  const fellBack: Partial<Record<ShownWhy, number>> = {};
  const flickered: Partial<Record<ShownWhy, number>> = {};
  let flickers = 0;
  shown.forEach((line, i) => {
    if (line.view !== 'home') counted(fellBack, line.why);
    const before = shown[i - 1];
    if (!before) return;
    frames[before.view] += line.after;
    if (i < 2 || before.view === 'home' || line.after > FLICKER_FRAMES) return;
    flickers++;
    counted(flickered, before.why);
  });
  return { changes: Math.max(0, shown.length - 1), flickers, frames, fellBack, flickered };
}

const p95Of = (times: PerfLine['frameMs']) => times?.p95 ?? 0;
const mostOf = (values: readonly number[]) => (values.length ? Math.max(...values) : null);
const gpuSummed = (times: readonly PerfLine['viewerGpu'][]) =>
  times.some((t) => t !== undefined)
    ? times.reduce<GpuTimes>((sum, t) => (t ? gpuTimesAdded(sum, t) : sum), noGpuTimes())
    : null;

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
    late: perf.map((l) => p95Of(l.lateMs)),
    work: perf.map((l) => p95Of(l.workMs)),
    busy: perf.map((l) => l.busyMs),
    viewerFrames: perf.map((l) => l.viewerFrames),
    viewerMs: perf.map((l) => l.viewerMs),
    viewerBeautiful: perf.reduce((sum, l) => sum + l.viewerBeautiful, 0),
    arFrames: perf.map((l) => l.arFrames),
    arMs: perf.map((l) => l.arMs),
    arOnGpu: perf.flatMap((l) => (l.arOnGpu ? [l.arOnGpu.mean] : [])),
    arOnGpuMost: mostOf(perf.flatMap((l) => (l.arOnGpu ? [l.arOnGpu.most] : []))),
    viewerGpu: gpuSummed(perf.map((l) => l.viewerGpu)),
    arGpu: gpuSummed(perf.map((l) => l.arGpu)),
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
const times = (t: PerfLine['frameMs']) =>
  t ? `median ${t.p50} ms, p95 ${t.p95} ms, max ${t.max} ms` : 'none';
const gpuOr = (gpu: GpuTimes | null) => (gpu ? gpuTimes(gpu) : 'not recorded');
const whys = (counts: Partial<Record<ShownWhy, number>>) =>
  Object.entries(counts)
    .map(([why, n]) => `${why} ${n}`)
    .join(', ') || 'none';

function headLines(meta: DiagnosticsMeta): string[] {
  const { app, device, summary } = meta;
  const version = app
    ? `${app.versionName} (${app.versionCode}, ${app.environment})`
    : 'not in the app';
  const first = summary.firstFixMs === null ? 'none' : s(summary.firstFixMs);
  return [
    `## Diagnostics: ${meta.kind}, ${meta.startedAt}, ${meta.seconds.toFixed(0)} s`,
    `- app ${version}; commit ${or(meta.commit, 'unknown')}; camera frames ${meta.frames ? 'sent' : 'not sent'}`,
    `- device: ${device.userAgent}; ${or(device.cores, '?')} cores, ${or(device.memoryGb, '?')} GB; screen ${device.screen.width} × ${device.screen.height} at ${device.screen.pixelRatio}`,
    `- AR frames ${summary.xrFrames}, dropped ${summary.dropped}; frame time ${times(summary.frameMs)}; each frame's own work ${times(summary.workMs)}`,
    `- the home viewer drew ${summary.viewerFrames} frames under AR (${or(summary.viewerMs, '?')} ms); the AR home view ${or(summary.arFrames, 'unknown')}`,
    `- long tasks ${summary.longTasks} (${summary.longTaskMs} ms); first position ${first}; corrections ${summary.corrections}; hottest ${or(summary.thermal, 'unknown')}; ended by ${or(summary.endedBy, 'unknown')}; error ${or(summary.error, 'none')}`,
  ];
}

function renderLines(d: DiagnosticsDigest, last: PerfLine | undefined): string[] {
  const tier = last?.viewerTier
    ? ` (tier ${last.viewerTier}, pixel ratio ${or(last.viewerPixelRatio, '?')})`
    : '';
  return [
    `- AR frame callbacks, p95 of each second: started late ${spread(d.late, 1)} ms, worked ${spread(d.work, 1)} ms; busy ${spread(d.busy)} ms a second`,
    `- the home viewer under AR, a second: ${spread(d.viewerFrames)} frames, drawing ${spread(d.viewerMs)} ms${tier}; ${d.viewerBeautiful} beautiful frames in all`,
    `- the AR home view, a second: ${spread(d.arFrames)} frames, drawing ${spread(d.arMs)} ms; frames on the GPU after each, itself included: ${spread(d.arOnGpu, 1)}, at most ${or(d.arOnGpuMost, 'unknown')}`,
    `- GPU time of a frame, by kind: the home viewer ${gpuOr(d.viewerGpu)}; the AR home view ${gpuOr(d.arGpu)}`,
  ];
}

function viewLines({ views }: DiagnosticsDigest): string[] {
  return [
    `- the view shown: ${views.changes} changes, ${views.flickers} of them back within ${FLICKER_FRAMES} frames; frames of the home ${views.frames.home}, of the simple shapes ${views.frames.shapes}, of the camera ${views.frames.camera}`,
    `- why it left the home: ${whys(views.fellBack)}; why the flickers: ${whys(views.flickered)}`,
  ];
}

function worstLines(worst: readonly Timed<PerfLine>[]): string[] {
  if (worst.length === 0) return [];
  const lines = [
    '',
    '| at | AR frames | dropped | busy | long tasks | viewer frames | viewer drawing | overlay changes |',
    '| -- | --------- | ------- | ---- | ---------- | ------------- | -------------- | --------------- |',
  ];
  for (const l of worst)
    lines.push(
      `| ${s(l.t)} | ${l.frames} | ${l.dropped} | ${l.busyMs} ms | ${l.longTasks} (${l.longTaskMs} ms) | ${l.viewerFrames} | ${l.viewerMs} ms | ${l.overlayChanges} |`,
    );
  return lines;
}

function secondLines(d: DiagnosticsDigest, last: PerfLine | undefined): string[] {
  const layer = last?.layer ? `${last.layer.width} × ${last.layer.height}` : 'unknown';
  return [
    `### Each second (${d.seconds})`,
    `- AR frames a second: ${spread(d.frames)}; dropped ${d.dropped}; long tasks ${d.longTasks} (${d.longTaskMs} ms)`,
    ...renderLines(d, last),
    `- page frames a second: ${spread(d.pageFrames)}; changes of the DOM overlay a second: ${spread(d.overlayChanges)}`,
    `- AR layer ${layer}, device pixel ratio ${or(last?.pixelRatio ?? null, '?')}, heap ${or(last?.heapMb ?? null, '?')} MB; thermal ${d.thermal.join(' → ') || 'unknown'}`,
    ...viewLines(d),
    ...worstLines(d.worstSeconds),
  ];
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
