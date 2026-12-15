import { median, p95 } from '../../hands/stats';
import { CATEGORIES, type ObjectCategory } from './categories';
import { PHASE_LABEL, PHASES, type PhaseName } from './plan';
import type { Loaded } from './types';

export interface Runs {
  median: number | null;
  p95: number | null;
  count: number;
}

export const runs = (values: readonly number[]): Runs => ({
  median: median(values),
  p95: p95(values),
  count: values.length,
});

export interface PhaseReport {
  phase: PhaseName;
  seconds: number;
  planned: number;
  frame: Runs;
  work: Runs;
  slowShare: number | null;
  thermal: string;
}

export interface ObjectsReport {
  state: string;
  during: string;
  camera: { granted: boolean; width: number; height: number; frames: number; withImage: number };
  readback: { width: number; height: number; ms: Runs };
  models: Loaded[];
  mainDetector: Loaded | null;
  phases: PhaseReport[];
  detector: {
    worker: Runs;
    roundTrip: Runs;
    main: Runs;
    skipped: number;
    perFrame: Record<ObjectCategory, number> | null;
  };
  mask: { ms: Runs; coverage: number | null; embedMs: Runs; dimensions: number | null };
  edgetam: { prepMs: Runs; encoderMs: Runs; decoderMs: Runs; coverage: number | null };
  memory: {
    deviceGb: number | null;
    pageMb: { before: number | null; loaded: number | null; end: number | null };
    workerMb: { loaded: number | null; end: number | null };
    fetchedMb: number | null;
  };
  failures: string[];
}

const NOT = 'not measured';
const ms = (value: number | null) => (value === null ? NOT : `${value.toFixed(1)} ms`);
const timed = ({ median: middle, p95: high, count }: Runs) =>
  count === 0 ? NOT : `${ms(middle)} median, ${ms(high)} p95 (${count} runs)`;
const percent = (value: number | null) => (value === null ? NOT : `${Math.round(value * 100)} %`);
const mb = (value: number | null) => (value === null ? 'unknown' : `${value.toFixed(1)} MB`);

const NAMES: Record<Loaded['name'], string> = {
  detector: 'detector',
  segmenter: 'MagicTouch',
  embedder: 'embedder',
  edgetam: 'EdgeTAM',
};

function loadedText({ name, ms: took, how, error }: Loaded): string {
  if (error !== null) return `${NAMES[name]} failed (${error})`;
  return `${NAMES[name]} on ${how}, ready in ${took === null ? NOT : `${Math.round(took)} ms`}`;
}

function phaseRows(phases: readonly PhaseReport[]): string[] {
  const reached = new Set(phases.map(({ phase }) => phase));
  return [
    '',
    '| Phase | Length | Frames | Frame time, median | p95 | Frames over 50 ms | The page’s own work in a frame, median | p95 | Thermal status |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...phases.map(
      ({ phase, seconds, planned, frame, work, slowShare, thermal }) =>
        `| ${PHASE_LABEL[phase]} | ${seconds.toFixed(0)} of ${planned} s | ${frame.count} | ${ms(frame.median)} | ${ms(frame.p95)} | ${percent(slowShare)} | ${ms(work.median)} | ${ms(work.p95)} | ${thermal} |`,
    ),
    ...PHASES.filter(({ phase }) => !reached.has(phase)).map(
      ({ phase, seconds }) =>
        `| ${PHASE_LABEL[phase]} | not run (${seconds} s planned) | | | | | | | |`,
    ),
    '',
  ];
}

const unless = (ran: Runs, text: string, phase: PhaseName, phases: readonly PhaseReport[]) => {
  if (ran.count > 0) return text;
  const run = phases.find((each) => each.phase === phase);
  if (!run) return `${NOT}: the session ended before its phase`;
  return `${NOT}: no run in the ${run.seconds.toFixed(0)} of ${run.planned} s its phase had`;
};

export function objectLines(report: ObjectsReport | string | null | undefined): string[] {
  if (!report) return [];
  if (typeof report === 'string') return [`- objects in AR: ${report}`];
  const { camera, readback, detector, mask, edgetam, memory } = report;
  const seen = camera.frames ? camera.withImage / camera.frames : null;
  const perFrame = detector.perFrame;
  return [
    `- objects in AR: ${report.state}`,
    `- the session while it measured: ${report.during}`,
    `- camera picture in the session: ${camera.granted ? 'granted' : 'not granted'}, ${camera.width} × ${camera.height}, in ${percent(seen)} of ${camera.frames} frames; read back at ${readback.width} × ${readback.height}: ${timed(readback.ms)}`,
    `- models in the worker: ${report.models.length ? report.models.map(loadedText).join('; ') : 'none loaded'}`,
    `- detector on the main thread: ${report.mainDetector ? loadedText(report.mainDetector) : 'not loaded'}`,
    ...phaseRows(report.phases),
    `- detector in the worker: ${timed(detector.worker)}; from the readback to the answer ${timed(detector.roundTrip)}; ${detector.skipped} frames not sent while the worker was busy`,
    `- detector on the main thread: ${timed(detector.main)}`,
    `- objects per detector frame: ${perFrame ? CATEGORIES.map((category) => `${category} ${perFrame[category].toFixed(1)}`).join(', ') : NOT}`,
    `- MagicTouch, a mask from a point: ${unless(mask.ms, `${timed(mask.ms)}, covering ${percent(mask.coverage)} of the picture (median); appearance vector ${timed(mask.embedMs)}, ${mask.dimensions ?? 'unknown'} numbers`, 'mask', report.phases)}`,
    `- EdgeTAM, a mask from a box: ${unless(edgetam.encoderMs, `resize ${timed(edgetam.prepMs)}; encoder ${timed(edgetam.encoderMs)}; decoder ${timed(edgetam.decoderMs)}; covering ${percent(edgetam.coverage)} of the picture (median)`, 'edgetam', report.phases)}`,
    `- memory the page can see: device ${memory.deviceGb === null ? 'unknown' : `${memory.deviceGb} GB`}; page heap ${mb(memory.pageMb.before)} before, ${mb(memory.pageMb.loaded)} with the models, ${mb(memory.pageMb.end)} at the end; worker heap ${mb(memory.workerMb.loaded)} with the models, ${mb(memory.workerMb.end)} at the end; ${mb(memory.fetchedMb)} of files fetched by the worker. A page cannot see the models' own memory in WebAssembly and on the GPU`,
    `- failures: ${report.failures.length ? report.failures.join('; ') : 'none'}`,
  ];
}
