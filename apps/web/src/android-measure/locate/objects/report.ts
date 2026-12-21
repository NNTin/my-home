import type { ActorId } from '@my-home/shared';
import { median, p95 } from '../../hands/stats';
import type { WriteKind } from '../../../live-feed/publish';
import { CATEGORIES, type ObjectCategory } from './categories';
import type { Inference } from './inference';
import { DETECTOR, HOME_WAIT_MS } from './plan';
import type { TrackingReport } from './tracking';
import type { Compared, Look } from './tracks';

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

export interface LooksReport {
  inference: Inference;
  sent: number;
  withPeople: number;
  withAnimals: number;
  small: number;
  answer: Runs;
  cut: Runs;
  side: Runs;
  kilobytes: Runs;
  coverage: Runs;
  confidence: Runs;
  within: Runs;
  between: Runs;
  failures: [why: string, times: number][];
}

export function likeness(kept: readonly (readonly Look[])[]): { within: Runs; between: Runs } {
  const within: number[] = [];
  const between: number[] = [];
  const looks = kept.flatMap((track, index) => track.map((look) => ({ look, index })));
  for (const [from, a] of looks.entries())
    for (const b of looks.slice(from + 1)) {
      if (a.look.model !== b.look.model) continue;
      const product = a.look.values.reduce((sum, v, i) => sum + v * (b.look.values[i] ?? 0), 0);
      (a.index === b.index ? within : between).push(product);
    }
  return { within: runs(within), between: runs(between) };
}

export interface CatsReport {
  known: { actorId: ActorId | null; name: string; kept: number; added: number }[];
  compared: Compared;
}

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
  people?: boolean;
  shared?: Record<WriteKind, number> | null;
  looks?: LooksReport | null;
  cats?: CatsReport;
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

function trackingLines({ tracking, shared, people }: ObjectsReport): string[] {
  if (!tracking) return [];
  const { animals, pictures } = tracking;
  return [
    `- animals tracked: ${tracking.shown} shown, ${tracking.mostAtOnce} at once at most; lost ${times(tracking.lost)}, back under the same marker ${times(tracking.returned)}`,
    `- two animals close together: ${tracking.crowded} sightings within 0.8 m of another animal took no look; ${tracking.doubted} returns another animal could have been dropped their name`,
    people
      ? `- people: ${tracking.people} shown as anonymous markers, with no crop, look or name`
      : '- people: not shown, the setting is off',
    `- their places: ${animals} boxes of animals in ${pictures} pictures; ${tracking.byDepth} placed by depth (${tracking.raised} of them off the floor), ${tracking.byFloor} by the floor under the box, ${tracking.unplaced} not placed, ${tracking.noPosition} while Locate had no checked position`,
    shared
      ? `- markers shared: ${shared.pose} writes with a place, ${shared.hide} that only hid a marker, ${shared.keepalive} keepalives`
      : '- markers shared: none, Share position was off',
  ];
}

function looksLines({ looks }: ObjectsReport): string[] {
  if (looks === undefined) return [];
  if (looks === null) return ['- crops for the masks service: none, Share position was off'];
  if (looks.inference === 'off' && looks.sent === 0)
    return ['- crops for the masks service: none, the masks service is off here'];
  const { sent, answer, side, kilobytes, cut, within, between, failures } = looks;
  const alike = ({ median: middle, count }: Runs) =>
    middle === null ? NOT : `${middle.toFixed(2)} median (${count} pairs)`;
  const middle = (value: number | null, digits: number, unit: string) =>
    value === null ? NOT : `${value.toFixed(digits)}${unit}`;
  return [
    `- crops for the masks service: ${sent} sent, ${answer.count} answered; from sending to the answer ${timed(answer)}; failures: ${failures.length ? failures.map(([why, count]) => `${why} (${times(count)})`).join('; ') : 'none'}`,
    `- the crops: shorter side ${middle(side.median, 0, ' px')} median, ${middle(kilobytes.median, 1, ' kB')} median, cut in ${middle(cut.median, 1, ' ms')} median; not cut: ${looks.withPeople} with people in or at the crop, ${looks.withAnimals} with another animal in or at the crop, ${looks.small} too small`,
    ...(looks.coverage.count === 0
      ? []
      : [
          `- the masks: the animal covers ${percent(looks.coverage.median)} of its crop, confidence ${percent(looks.confidence.median)} (medians of ${looks.coverage.count} kept answers)`,
          `- likeness of the appearance vectors, 1 is the same: of one sighting ${alike(within)}, of different sightings ${alike(between)}`,
        ]),
  ];
}

function catsLines({ cats }: ObjectsReport): string[] {
  if (!cats) return [];
  const { known, compared } = cats;
  if (known.length === 0) return ['- cats this phone knows: none'];
  return known
    .map(({ actorId, name, kept, added }) => {
      const values = compared.alike.get(actorId) ?? [];
      const low = p95(values.map((value) => -value));
      const likes =
        low === null
          ? 'no look compared'
          : `likeness of ${values.length} looks to it ${(median(values) ?? 0).toFixed(2)} median, ${(-low).toFixed(2)} or more for 95 %`;
      return `- cats this phone knows: ${name}, ${kept} looks kept, ${added} added in this session; ${likes}`;
    })
    .concat(
      `- recognised: an animal had a name after ${compared.named} of ${compared.looks} looks`,
    );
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
    ...looksLines(report),
    ...catsLines(report),
    `- object failures: ${report.failures.length ? report.failures.join('; ') : 'none'}`,
  ];
}
