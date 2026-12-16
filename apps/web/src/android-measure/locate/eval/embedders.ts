import { median } from '../../hands/stats';
import {
  alikeTo,
  claimOf,
  LATEST,
  LOOKS_LEAST,
  mostDifferent,
  type CatVectors,
} from '../objects/identity';
import type { Look } from '../objects/tracks';
import type { ClipLabels } from './labels';
import type { PlannedCrop, Simulated } from './simulate';
import { trackTruth } from './truth';

export const ENROLLED_MOST = 20;

export interface ClipLooks {
  labels: ClipLabels;
  simulated: Simulated;
  looks: ReadonlyMap<string, Look>;
}

export interface Enrolled {
  cats: CatVectors[];
  used: Set<string>;
}

export interface EmbedderScore {
  embedder: string;
  enrolled: number;
  looks: number;
  same: number | null;
  other: number | null;
  nearest: number;
  windows: number;
  right: number;
  wrong: number;
  abstained: number;
}

const byTime = (a: PlannedCrop, b: PlannedCrop) => a.ms - b.ms;
const usedKey = (clip: string, key: string) => `${clip}/${key}`;

export function enrol(clips: readonly ClipLooks[]): Enrolled {
  const vectors = new Map<string, Look[]>();
  const used = new Set<string>();
  for (const { labels, simulated, looks } of clips) {
    if (labels.kind !== 'alone' || !labels.cat) continue;
    const crops = [...simulated.crops].sort(byTime);
    const half = crops.slice(0, Math.ceil(crops.length / 2));
    const kept = vectors.get(labels.cat) ?? [];
    for (const { key } of half) {
      const look = looks.get(key);
      if (!look) continue;
      kept.push(look);
      used.add(usedKey(labels.clip, key));
    }
    vectors.set(labels.cat, kept);
  }
  const cats = [...vectors].map(([actorId, looks]) => ({
    actorId,
    vectors: mostDifferent(looks, ENROLLED_MOST),
  }));
  return { cats, used };
}

export function scoreEmbedder(embedder: string, clips: readonly ClipLooks[]): EmbedderScore {
  const { cats, used } = enrol(clips);
  const known = new Set(cats.map(({ actorId }) => actorId));
  const same: number[] = [];
  const other: number[] = [];
  const score: EmbedderScore = {
    embedder,
    enrolled: cats.reduce((sum, { vectors }) => sum + vectors.length, 0),
    looks: 0,
    same: null,
    other: null,
    nearest: 0,
    windows: 0,
    right: 0,
    wrong: 0,
    abstained: 0,
  };
  for (const { labels, simulated, looks } of clips) {
    const truth = trackTruth(labels, simulated);
    const sequences = new Map<number, Look[]>();
    for (const crop of [...simulated.crops].sort(byTime)) {
      const cat = truth.get(crop.track);
      const look = looks.get(crop.key);
      if (!look || !cat || !known.has(cat) || used.has(usedKey(labels.clip, crop.key))) continue;
      score.looks++;
      const likeness = cats.map(({ actorId, vectors }) => ({
        actorId,
        alike: alikeTo(look, vectors) ?? -1,
      }));
      for (const { actorId, alike } of likeness) (actorId === cat ? same : other).push(alike);
      const [best] = [...likeness].sort((a, b) => b.alike - a.alike);
      if (best?.actorId === cat) score.nearest++;
      const sequence = sequences.get(crop.track) ?? [];
      sequence.push(look);
      sequences.set(crop.track, sequence);
      if (sequence.length < LOOKS_LEAST) continue;
      score.windows++;
      const claim = claimOf(sequence.slice(-LATEST), cats);
      if (!claim) score.abstained++;
      else if (claim.actorId === cat) score.right++;
      else score.wrong++;
    }
  }
  return { ...score, same: median(same), other: median(other) };
}

const share = (part: number, whole: number) =>
  whole === 0 ? '–' : `${Math.round((part / whole) * 100)} %`;
const value = (number: number | null) => (number === null ? '–' : number.toFixed(2));

export function embeddersMarkdown(scores: readonly EmbedderScore[]): string[] {
  return [
    '### Embedders',
    '',
    'Enrolled from the first half of each cat-alone clip (at most 20 most different looks per cat); scored on every other look of a known cat. Likeness is the mean of the three nearest enrolled vectors, as on the phone; the rule is the phone’s (five latest looks, 0.5 at least, 0.08 ahead of the other cat).',
    '',
    '| Embedder | Enrolled | Looks | Alike, same cat | Alike, other cat | Nearest is right | Windows | Rule: right | Rule: wrong | Rule: abstained |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...scores.map(
      (one) =>
        `| ${one.embedder} | ${one.enrolled} | ${one.looks} | ${value(one.same)} | ${value(one.other)} | ${share(one.nearest, one.looks)} | ${one.windows} | ${share(one.right, one.windows)} | ${share(one.wrong, one.windows)} | ${share(one.abstained, one.windows)} |`,
    ),
  ];
}
