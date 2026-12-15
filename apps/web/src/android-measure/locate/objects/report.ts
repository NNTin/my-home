import { median, p95 } from '../../hands/stats';
import { CATEGORIES, type ObjectCategory } from './categories';
import { HOME_WAIT_MS, PHASE_LABEL, variantOf, type PhaseName } from './plan';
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
  loaded: Loaded | null;
  unavailable: string | null;
  loading: Runs;
  seconds: number;
  frame: Runs;
  slowShare: number | null;
  thermal: string;
  detector: Runs;
  answer: Runs;
  first: number | null;
  encode: Runs;
  decode: Runs;
  skipped: number;
  perFrame: Record<ObjectCategory, number> | null;
}

export interface ObjectsReport {
  state: string;
  home: 'drawn' | 'not drawn' | 'not reached';
  camera: { granted: boolean; width: number; height: number; frames: number; withImage: number };
  readback: { width: number; height: number; ms: Runs };
  phases: PhaseReport[];
  memory: {
    deviceGb: number | null;
    pageMb: { before: number | null; end: number | null };
  };
  failures: string[];
}

const NOT = 'not measured';
const ms = (value: number | null) => (value === null ? NOT : `${value.toFixed(1)} ms`);
const timed = ({ median: middle, p95: high, count }: Runs) =>
  count === 0 ? NOT : `${ms(middle)} median, ${ms(high)} p95 (${count} runs)`;
const percent = (value: number | null) => (value === null ? NOT : `${Math.round(value * 100)} %`);
const mb = (value: number | null) => (value === null ? 'unknown' : `${value.toFixed(1)} MB`);

const HOME: Record<ObjectsReport['home'], string> = {
  drawn: 'once the home was drawn',
  'not drawn': `without the home: it was not drawn after ${HOME_WAIT_MS / 1000} s`,
  'not reached': 'never: the session ended while it waited for the home',
};

function readyText({ phase, loaded, unavailable }: PhaseReport): string {
  if (!variantOf(phase)) return '—';
  if (unavailable !== null) return `not run (${unavailable})`;
  if (!loaded) return 'still loading';
  return `${loaded.how}, in ${loaded.ms === null ? NOT : `${Math.round(loaded.ms)} ms`}`;
}

function frameRows(phases: readonly PhaseReport[]): string[] {
  return [
    '',
    '| Phase | Model ready | Frame time while it loaded, median | Length | Frames | Frame time, median | p95 | Frames over 50 ms | Thermal status |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...phases.map(
      (phase) =>
        `| ${PHASE_LABEL[phase.phase]} | ${readyText(phase)} | ${phase.loading.count ? ms(phase.loading.median) : '—'} | ${phase.seconds.toFixed(0)} s | ${phase.frame.count} | ${ms(phase.frame.median)} | ${ms(phase.frame.p95)} | ${percent(phase.slowShare)} | ${phase.thermal} |`,
    ),
    '',
  ];
}

function detectorRows(phases: readonly PhaseReport[]): string[] {
  const measured = phases.filter(({ phase }) => variantOf(phase));
  if (measured.length === 0) return [];
  return [
    '| Detector | Its own time, median | p95 | Runs | Picture read to answer, median | p95 | First answer | Pictures not sent (busy) | Objects per picture |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...measured.map(
      ({ phase, detector, answer, first, skipped, perFrame }) =>
        `| ${PHASE_LABEL[phase]} | ${ms(detector.median)} | ${ms(detector.p95)} | ${detector.count} | ${ms(answer.median)} | ${ms(answer.p95)} | ${ms(first)} | ${skipped} | ${perFrame ? CATEGORIES.map((category) => `${category} ${perFrame[category].toFixed(1)}`).join(', ') : NOT} |`,
    ),
    '',
  ];
}

export function objectLines(report: ObjectsReport | string | null | undefined): string[] {
  if (!report) return [];
  if (typeof report === 'string') return [`- objects in AR: ${report}`];
  const { camera, readback, memory } = report;
  const seen = camera.frames ? camera.withImage / camera.frames : null;
  const app = report.phases.find(({ phase }) => phase === 'native');
  return [
    `- objects in AR: ${report.state}; started ${HOME[report.home]}`,
    `- camera picture in the session: ${camera.granted ? 'granted' : 'not granted'}, ${camera.width} × ${camera.height}, in ${percent(seen)} of ${camera.frames} frames; read back at ${readback.width} × ${readback.height}: ${timed(readback.ms)}`,
    ...frameRows(report.phases),
    ...detectorRows(report.phases),
    `- the way to the app: JPEG in a worker ${app ? timed(app.encode) : NOT}; the app’s decoding ${app ? timed(app.decode) : NOT}`,
    `- memory the page can see: device ${memory.deviceGb === null ? 'unknown' : `${memory.deviceGb} GB`}; page heap ${mb(memory.pageMb.before)} before, ${mb(memory.pageMb.end)} at the end. A page cannot see a model’s own memory, in a worker or in the app`,
    `- failures: ${report.failures.length ? report.failures.join('; ') : 'none'}`,
  ];
}
