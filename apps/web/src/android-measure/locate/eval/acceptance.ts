import { quantile } from '../../hands/stats';
import type { ClipLabels } from './labels';
import type { Simulated, Snapshot } from './simulate';
import { bestMatch, MATCH_IOU, nearestAnswer, trackTruth } from './truth';

export const RETURN_NAMED_MS = 5_000;

export interface Acceptance {
  clip: string;
  kind: ClipLabels['kind'];
  detected: { cat: [number, number]; person: [number, number] };
  shownTracks: number;
  positionErrors: number[];
  switches: number;
  namedWrong: [number, number];
  returns: { right: number; wrong: number; abstained: number };
}

function detection(labels: ClipLabels, simulated: Simulated) {
  const counts = { cat: [0, 0] as [number, number], person: [0, 0] as [number, number] };
  for (const frame of labels.frames) {
    const answer = nearestAnswer(simulated.answers, frame.ms);
    for (const labelled of frame.boxes) {
      if (!labelled.visible) continue;
      const count = counts[labelled.kind];
      count[1]++;
      const match = answer && bestMatch(answer, labelled);
      if (match && match.iou >= MATCH_IOU) count[0]++;
    }
  }
  return counts;
}

function positions(labels: ClipLabels, snapshots: readonly Snapshot[]): number[] {
  return labels.places.flatMap(({ fromMs, toMs, x, z }) =>
    snapshots
      .filter(({ ms }) => ms >= fromMs && ms <= toMs)
      .map((one) => Math.hypot(one.x - x, one.z - z)),
  );
}

function identity(truth: ReadonlyMap<number, string>, snapshots: readonly Snapshot[]) {
  let switches = 0;
  const wrong: [number, number] = [0, 0];
  const returns = { right: 0, wrong: 0, abstained: 0 };
  const last = new Map<number, string>();
  for (const [index, one] of snapshots.entries()) {
    const cat = truth.get(one.track);
    if (!cat) continue;
    if (one.name !== null) {
      wrong[1]++;
      if (one.name !== cat) wrong[0]++;
      const before = last.get(one.track);
      if (before !== undefined && before !== one.name) switches++;
      last.set(one.track, one.name);
    }
    if (!one.returned) continue;
    const named = snapshots
      .slice(index)
      .find(
        (later) =>
          later.track === one.track && later.ms - one.ms <= RETURN_NAMED_MS && later.name !== null,
      );
    if (!named) returns.abstained++;
    else if (named.name === cat) returns.right++;
    else returns.wrong++;
  }
  return { switches, namedWrong: wrong, returns };
}

export function acceptance(
  labels: ClipLabels,
  simulated: Simulated,
  named: Simulated | null,
): Acceptance {
  const truth = trackTruth(labels, named ?? simulated);
  const shown = new Set(simulated.snapshots.map(({ track }) => track));
  return {
    clip: labels.clip,
    kind: labels.kind,
    detected: detection(labels, simulated),
    shownTracks: shown.size,
    positionErrors: positions(labels, simulated.snapshots),
    ...(named
      ? identity(truth, named.snapshots)
      : { switches: 0, namedWrong: [0, 0], returns: { right: 0, wrong: 0, abstained: 0 } }),
  };
}

const share = ([part, whole]: readonly [number, number]) =>
  whole === 0 ? '–' : `${Math.round((part / whole) * 100)} % of ${whole}`;
const metres = (value: number | null) => (value === null ? '–' : `${value.toFixed(2)} m`);

export function acceptanceMarkdown(rows: readonly Acceptance[]): string[] {
  const errors = rows.flatMap(({ positionErrors }) => positionErrors);
  const returns = rows.reduce(
    (sum, { returns: one }) => ({
      right: sum.right + one.right,
      wrong: sum.wrong + one.wrong,
      abstained: sum.abstained + one.abstained,
    }),
    { right: 0, wrong: 0, abstained: 0 },
  );
  const back = returns.right + returns.wrong + returns.abstained;
  const sum = (pick: (row: Acceptance) => readonly [number, number]) =>
    rows.reduce<[number, number]>(
      (all, row) => [all[0] + pick(row)[0], all[1] + pick(row)[1]],
      [0, 0],
    );
  return [
    '### Acceptance',
    '',
    '| Clip | Kind | Cats detected | People detected | Tracks shown | Position error, median | Identity switches | Named wrong |',
    '| --- | --- | --- | --- | --- | --- | --- | --- |',
    ...rows.map(
      (row) =>
        `| ${row.clip} | ${row.kind} | ${share(row.detected.cat)} | ${share(row.detected.person)} | ${row.shownTracks} | ${metres(quantile(row.positionErrors, 0.5))} | ${row.switches} | ${share(row.namedWrong)} |`,
    ),
    '',
    `- a cat in view detected: ${share(sum((row) => row.detected.cat))} labelled boxes (target 80 %)`,
    `- tracks shown in the empty walks: ${rows.filter(({ kind }) => kind === 'empty').reduce((all, { shownTracks }) => all + shownTracks, 0)} (target none)`,
    `- position error: median ${metres(quantile(errors, 0.5))}, 90 % ${metres(quantile(errors, 0.9))} over ${errors.length} placed sightings (targets 0.4 m and 0.8 m)`,
    `- identity switches between two cats: ${rows.filter(({ kind }) => kind === 'two-cats').reduce((all, { switches }) => all + switches, 0)} (target none)`,
    `- returns: ${back}; wrong cat ${share([returns.wrong, back])} (target under 2 %), right ${returns.right}, abstained ("a cat") ${returns.abstained}`,
  ];
}

export function masksMarkdown(ious: readonly number[]): string[] {
  const at = (q: number) => quantile(ious, q)?.toFixed(2) ?? '–';
  const good = ious.filter((value) => value >= 0.75).length;
  return [
    '### The service’s masks against the reference masks',
    '',
    ious.length === 0
      ? '- no labelled cat box had a crop of the service'
      : `- intersection over union of ${ious.length} labelled cats: median ${at(0.5)}, 10 % under ${at(0.1)}; ${share([good, ious.length])} at 0.75 or more`,
  ];
}
