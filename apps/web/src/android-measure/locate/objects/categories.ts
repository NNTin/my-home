import { CLASSIFIER_LABELS } from '../../../vision/classifier';

export type ObjectCategory = 'people' | 'animals' | 'furniture' | 'other';

const ANIMALS = new Set([
  'bird',
  'cat',
  'dog',
  'horse',
  'sheep',
  'cow',
  'elephant',
  'bear',
  'zebra',
  'giraffe',
]);

const FURNITURE = new Set([
  'chair',
  'couch',
  'potted plant',
  'bed',
  'dining table',
  'toilet',
  'tv',
  'microwave',
  'oven',
  'toaster',
  'sink',
  'refrigerator',
  'clock',
  'vase',
  'bench',
]);

export function categoryOf(name: string): ObjectCategory {
  const known = name.trim().toLowerCase();
  if (known === 'person') return 'people';
  if (ANIMALS.has(known)) return 'animals';
  return FURNITURE.has(known) ? 'furniture' : 'other';
}

export const CATEGORIES: readonly ObjectCategory[] = ['people', 'animals', 'furniture', 'other'];

export function classifierCategoryOf(
  label: { index: number; text: string } | undefined,
): ObjectCategory {
  const known = label && CLASSIFIER_LABELS[label.index];
  return known && known[0] === label.text ? known[1] : 'other';
}
