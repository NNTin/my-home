import { categoryOf } from '../objects/categories';
import { cropOf } from '../objects/crops';
import type { Box } from '../objects/types';
import { LABEL_EVERY, type ClipLabels, type LabelledFrame } from './labels';
import type { Simulated, Size } from './simulate';
import { bestMatch, MATCH_IOU, nearestAnswer } from './truth';

export const FRAME_MS = 100;
export const SHEET_EVERY_MS = LABEL_EVERY * FRAME_MS;

export interface MaskJob {
  ms: number;
  labelled: Box;
  crop: Box;
  box: Box;
}

export function sheetTimes(simulated: Simulated): number[] {
  const last = simulated.answers.at(-1)?.ms ?? 0;
  const times: number[] = [];
  for (let ms = SHEET_EVERY_MS / 2; ms <= last; ms += SHEET_EVERY_MS) times.push(ms);
  return times;
}

export function skeleton(
  clip: string,
  { kind, cat }: Pick<ClipLabels, 'kind' | 'cat'>,
  simulated: Simulated,
): ClipLabels {
  const seen = new Set<number>();
  const frames = sheetTimes(simulated).flatMap((at): LabelledFrame[] => {
    const answer = nearestAnswer(simulated.answers, at);
    if (!answer || seen.has(answer.ms)) return [];
    seen.add(answer.ms);
    const boxes = answer.found.flatMap(({ name, box }) => {
      const category = categoryOf(name);
      if (category !== 'animals' && category !== 'people') return [];
      const isCat = category === 'animals';
      return [
        {
          kind: isCat ? ('cat' as const) : ('person' as const),
          box,
          cat: isCat ? cat : null,
          visible: true,
        },
      ];
    });
    return [{ ms: answer.ms, boxes }];
  });
  return { clip, kind, cat, frames, places: [] };
}

export function maskJobs(labels: ClipLabels, simulated: Simulated, size: Size): MaskJob[] {
  return labels.frames.flatMap(({ ms, boxes }) => {
    const answer = nearestAnswer(simulated.answers, ms);
    if (!answer) return [];
    return boxes.flatMap((labelled) => {
      if (labelled.kind !== 'cat' || !labelled.visible) return [];
      const match = bestMatch(answer, labelled);
      const crop = match && match.iou >= MATCH_IOU && cropOf(match.found.box, size, answer.view);
      if (!crop) return [];
      const { left, top, width, height } = crop;
      return [
        {
          ms: answer.ms,
          labelled: labelled.box,
          crop: [left / size.width, top / size.height, width / size.width, height / size.height],
          box: crop.box,
        },
      ];
    });
  });
}
