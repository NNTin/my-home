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

type Store = Pick<Storage, 'getItem' | 'setItem'>;

const storage = (): Store | undefined => {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
};

export function readCategories(store: Store | undefined = storage()): CategoryChoice {
  let kept: unknown;
  try {
    kept = JSON.parse(store?.getItem(CATEGORIES_KEY) ?? 'null');
  } catch {
    kept = null;
  }
  const choice = { ...DEFAULT_CATEGORIES };
  if (kept && typeof kept === 'object')
    for (const category of SUGGESTION_CATEGORIES) {
      const value = (kept as Record<string, unknown>)[category];
      if (typeof value === 'boolean') choice[category] = value;
    }
  return choice;
}

export function writeCategories(choice: CategoryChoice, store: Store | undefined = storage()) {
  try {
    store?.setItem(CATEGORIES_KEY, JSON.stringify(choice));
  } catch {
    return;
  }
}
