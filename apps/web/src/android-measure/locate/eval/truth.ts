import type { Box } from '../objects/types';
import type { ClipLabels, LabelledBox } from './labels';
import type { Answer, SeenFound, Simulated } from './simulate';

export const MATCH_IOU = 0.5;
export const TRUTH_IOU = 0.3;
export const NEAR_MS = 300;

export function iou([ax, ay, aw, ah]: Box, [bx, by, bw, bh]: Box): number {
  const width = Math.max(0, Math.min(ax + aw, bx + bw) - Math.max(ax, bx));
  const height = Math.max(0, Math.min(ay + ah, by + bh) - Math.max(ay, by));
  const inside = width * height;
  const union = aw * ah + bw * bh - inside;
  return union > 0 ? inside / union : 0;
}

export function nearestAnswer(answers: readonly Answer[], ms: number): Answer | null {
  let best: Answer | null = null;
  for (const answer of answers)
    if (!best || Math.abs(answer.ms - ms) < Math.abs(best.ms - ms)) best = answer;
  return best && Math.abs(best.ms - ms) <= NEAR_MS ? best : null;
}

const NAMES: Record<LabelledBox['kind'], readonly string[]> = {
  cat: ['cat', 'dog'],
  person: ['person'],
};

export function bestMatch(answer: Answer, labelled: LabelledBox) {
  let best: { iou: number; track: number | null; found: SeenFound } | null = null;
  for (const one of answer.found) {
    if (!NAMES[labelled.kind].includes(one.name.trim().toLowerCase())) continue;
    const value = iou(one.box, labelled.box);
    if (!best || value > best.iou) best = { iou: value, track: one.track, found: one };
  }
  return best;
}

export function trackTruth(labels: ClipLabels, simulated: Simulated): Map<number, string> {
  const votes = new Map<number, Map<string, number>>();
  const vote = (track: number, cat: string) => {
    const counts = votes.get(track) ?? new Map<string, number>();
    counts.set(cat, (counts.get(cat) ?? 0) + 1);
    votes.set(track, counts);
  };
  if (labels.kind === 'alone' && labels.cat)
    for (const answer of simulated.answers)
      for (const { track } of answer.found) if (track !== null) vote(track, labels.cat);
  for (const frame of labels.frames) {
    const answer = nearestAnswer(simulated.answers, frame.ms);
    if (!answer) continue;
    for (const labelled of frame.boxes) {
      if (labelled.kind !== 'cat' || labelled.cat === null) continue;
      const match = bestMatch(answer, labelled);
      if (match && match.track !== null && match.iou >= TRUTH_IOU) vote(match.track, labelled.cat);
    }
  }
  const truth = new Map<number, string>();
  for (const [track, counts] of votes) {
    const [best] = [...counts].sort((a, b) => b[1] - a[1]);
    if (best) truth.set(track, best[0]);
  }
  return truth;
}
