import { useEffect, useState } from 'react';
import { SkToggle } from '../hud/SkToggle';
import { inScope } from '../scope/scope';
import {
  CATEGORIES_KEY,
  CATEGORY_NAMES,
  readCategories,
  SUGGESTION_CATEGORIES,
  writeCategories,
  type CategoryChoice,
} from './categories';

export function useCategories(): [CategoryChoice, (next: CategoryChoice) => void] {
  const [choice, setChoice] = useState(() => readCategories());
  useEffect(
    () =>
      inScope((scope) => {
        scope.listen(window, 'storage', (event: StorageEvent) => {
          if (event.key === CATEGORIES_KEY) setChoice(readCategories());
        });
      }),
    [],
  );
  const choose = (next: CategoryChoice) => {
    writeCategories(next);
    setChoice(next);
  };
  return [choice, choose];
}

export function SuggestionCategories({
  choice,
  onChange,
}: {
  choice: CategoryChoice;
  onChange(next: CategoryChoice): void;
}) {
  return (
    <fieldset className="suggestion-categories">
      <legend>Suggestions from photos</legend>
      {SUGGESTION_CATEGORIES.map((category) => (
        <SkToggle
          key={category}
          className="toggle"
          size="compact"
          label={CATEGORY_NAMES[category]}
          checked={choice[category]}
          onChange={(on) => onChange({ ...choice, [category]: on })}
        >
          {CATEGORY_NAMES[category]}
        </SkToggle>
      ))}
    </fieldset>
  );
}
