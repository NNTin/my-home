import { CATEGORIES_VERSION, storedCategories } from '@my-home/shared';
import { readStored, storedValue, writeStored } from '../storage/stored';

export const SUGGESTION_CATEGORIES = ['furniture', 'animals', 'people', 'other'] as const;
export type SuggestionCategory = (typeof SUGGESTION_CATEGORIES)[number];

export const CATEGORIES_KEY = 'my-home.suggestions.categories';

export type CategoryChoice = Readonly<Record<SuggestionCategory, boolean>>;

export const DEFAULT_CATEGORIES: CategoryChoice = {
  furniture: true,
  animals: true,
  people: false,
  other: true,
};

export const CATEGORY_NAMES: Readonly<Record<SuggestionCategory, string>> = {
  furniture: 'Furniture',
  animals: 'Animals',
  people: 'People',
  other: 'Other',
};

export { CATEGORIES_VERSION };

type Store = Pick<Storage, 'getItem' | 'setItem'>;

const StoredCategories = storedCategories(DEFAULT_CATEGORIES);

export function readCategories(store?: Store): CategoryChoice {
  return (
    storedValue(readStored(CATEGORIES_KEY, StoredCategories, store))?.value ?? DEFAULT_CATEGORIES
  );
}

export function writeCategories(choice: CategoryChoice, store?: Store) {
  writeStored(
    CATEGORIES_KEY,
    StoredCategories,
    { v: CATEGORIES_VERSION, value: { ...choice } },
    store,
  );
}
