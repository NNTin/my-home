import { median, p95 } from '../../hands/stats';
import type { WriteKind } from '../../../live-feed/publish';
import { CATEGORIES, type ObjectCategory } from './categories';
import { DETECTOR, HOME_WAIT_MS } from './plan';
import type { TrackingReport } from './tracking';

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

export interface ObjectsReport {
  home: 'drawn' | 'not drawn' | 'not reached';
  readyMs: number | null;
  stopped: string | null;
  camera: { granted: boolean; width: number; height: number; frames: number; withImage: number };
  readback: { width: number; height: number; ms: Runs };
  seconds: number;
  loading: Runs;
  frame: Runs;
  slowShare: number | null;
  thermal: string;
  detector: Runs;
  answer: Runs;
  first: number | null;
  notSent: number;
  wholes: number;
  perPicture: Record<ObjectCategory, number> | null;
  failures: string[];
  tracking?: TrackingReport;
  shared?: Record<WriteKind, number> | null;
}

const NOT = 'not measured';
const ms = (value: number | null) => (value === null ? NOT : `${value.toFixed(1)} ms`);
const timed = ({ median: middle, p95: high, count }: Runs) =>
  count === 0 ? NOT : `${ms(middle)} median, ${ms(high)} p95 (${count} runs)`;
const percent = (value: number | null) => (value === null ? NOT : `${Math.round(value * 100)} %`);

const HOME: Record<ObjectsReport['home'], string> = {
  drawn: 'loaded once the home was drawn',
  'not drawn': `loaded without the home, which was not drawn after ${HOME_WAIT_MS / 1000} s`,
  'not reached': 'not loaded: the session ended while it waited for the home',
};

function stateText({ home, readyMs, stopped, seconds }: ObjectsReport): string {
  if (readyMs === null) return stopped ? `off (${stopped})` : HOME[home];
  const ran = `ready in ${Math.round(readyMs)} ms, ${HOME[home]}; it ran for ${seconds.toFixed(0)} s`;
  return stopped ? `${ran}, then stopped (${stopped})` : ran;
}

const times = (count: number) => (count === 1 ? 'once' : `${count} times`);

function trackingLines({ tracking, shared }: ObjectsReport): string[] {
  if (!tracking) return [];
  const { animals, pictures } = tracking;
  return [
    `- animals tracked: ${tracking.shown} shown, ${tracking.mostAtOnce} at once at most; lost ${times(tracking.lost)}, back under the same marker ${times(tracking.returned)}`,
    `- their places: ${animals} boxes of animals in ${pictures} pictures; ${tracking.byDepth} placed by depth (${tracking.raised} of them off the floor), ${tracking.byFloor} by the floor under the box, ${tracking.unplaced} not placed, ${tracking.noPosition} while Locate had no checked position`,
    shared
      ? `- markers shared: ${shared.pose} writes with a place, ${shared.hide} that only hid a marker, ${shared.keepalive} keepalives`
      : '- markers shared: none, Share position was off',
  ];
}

export function objectLines(report: ObjectsReport): string[] {
  const { camera, readback, detector, perPicture } = report;
  const seen = camera.frames ? camera.withImage / camera.frames : null;
  const rate = report.seconds > 0 ? `${(detector.count / report.seconds).toFixed(1)}` : NOT;
  return [
    `- objects in AR: ${DETECTOR}: ${stateText(report)}`,
    `- camera picture in the session: ${camera.granted ? 'granted' : 'not granted'}, ${camera.width} × ${camera.height}, in ${percent(seen)} of ${camera.frames} frames; read back at ${readback.width} × ${readback.height}: ${timed(readback.ms)}`,
    `- the detector: its own time ${timed(detector)}, ${rate} answers a second; from reading the picture to the answer ${ms(report.answer.median)} median, ${ms(report.answer.p95)} p95; first answer after ${ms(report.first)}; ${report.notSent} pictures not sent while it was busy`,
    `- what it saw, in true proportion: the middle square of ${detector.count - report.wholes} pictures, the whole picture of ${report.wholes}`,
    `- objects per picture: ${perPicture ? CATEGORIES.map((category) => `${category} ${perPicture[category].toFixed(1)}`).join(', ') : NOT}`,
    `- AR frames with the detector: ${report.frame.count}, ${ms(report.frame.median)} median, ${ms(report.frame.p95)} p95, ${percent(report.slowShare)} over 50 ms; while it loaded ${ms(report.loading.median)} median; thermal status ${report.thermal}`,
    ...trackingLines(report),
    `- object failures: ${report.failures.length ? report.failures.join('; ') : 'none'}`,
  ];
}
