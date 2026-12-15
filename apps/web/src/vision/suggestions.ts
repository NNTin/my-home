import type { CatalogTypeName } from '@my-home/shared';
import type { VisionLabel } from '@my-home/shared/android';
import type { CategoryChoice, SuggestionCategory } from './categories';
import { LABEL_TYPES, LABELS } from './labels';

export const SUGGESTION_THRESHOLD = 0.6;
export const MAX_SUGGESTIONS = 5;

export function categoryOf(
  label: Pick<VisionLabel, 'index' | 'text'>,
): SuggestionCategory | undefined {
  const known = LABELS[label.index];
  return known && known[0] === label.text ? known[1] : undefined;
}

export interface Suggestion {
  index: number;
  text: string;
  category: SuggestionCategory;
  confidence: number;
  types: readonly CatalogTypeName[];
}

export function suggestionsOf(
  labels: readonly VisionLabel[],
  choice: CategoryChoice,
  { threshold = SUGGESTION_THRESHOLD, most = MAX_SUGGESTIONS } = {},
): Suggestion[] {
  const seen = new Set<number>();
  const shown: Suggestion[] = [];
  for (const label of [...labels].sort((a, b) => b.confidence - a.confidence)) {
    const category = categoryOf(label);
    if (!category || !choice[category] || label.confidence < threshold || seen.has(label.index))
      continue;
    seen.add(label.index);
    shown.push({
      index: label.index,
      text: label.text,
      category,
      confidence: label.confidence,
      types: LABEL_TYPES[label.text] ?? [],
    });
    if (shown.length === most) break;
  }
  return shown;
}
