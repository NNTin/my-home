// @vitest-environment node
import { readFileSync } from 'node:fs';
import { catalog } from '@my-home/shared';
import { describe, expect, it } from 'vitest';
import { LABEL_TYPES, LABELER, LABELS } from './labels';
import {
  CATEGORIES_KEY,
  CATEGORIES_VERSION,
  DEFAULT_CATEGORIES,
  readCategories,
  SUGGESTION_CATEGORIES,
  writeCategories,
} from './categories';
import { categoryOf, suggestionsOf } from './suggestions';

const versions = readFileSync(
  new URL('../../../android/gradle/libs.versions.toml', import.meta.url),
  'utf8',
);
const label = (text: string, confidence: number) => {
  const index = LABELS.findIndex(([name]) => name === text);
  if (index < 0) throw new Error(`${text} is no label of the model`);
  return { index, text, confidence };
};
const all = { furniture: true, animals: true, people: true, other: true };

describe('the allow-list of labels', () => {
  it('puts every label of the bundled labeler in exactly one category', () => {
    expect(LABELS).toHaveLength(447);
    expect(new Set(LABELS.map(([name]) => name)).size).toBe(447);
    for (const [name, category] of LABELS) expect(SUGGESTION_CATEGORIES, name).toContain(category);
  });

  it('belongs to the labeler the APK bundles, so a new model fails here until the list follows', () => {
    expect(versions).toMatch(
      new RegExp(`^mlkit-labeling = "${LABELER.replace(/\./g, '\\.')}"$`, 'm'),
    );
  });

  it('names only catalogue types that exist, and only for furniture labels', () => {
    const types = new Set(catalog.types.map((type) => type.id));
    for (const [name, mapped] of Object.entries(LABEL_TYPES)) {
      expect(categoryOf(label(name, 1)), name).toBe('furniture');
      for (const type of mapped) expect(types, `${name} → ${type}`).toContain(type);
    }
  });

  it('has people, animals and furniture where one expects them', () => {
    for (const name of ['Person', 'Human', 'Baby', 'Child', 'Hand', 'Selfie'])
      expect(categoryOf(label(name, 1)), name).toBe('people');
    for (const name of ['Dog', 'Cat', 'Bird', 'Pet'])
      expect(categoryOf(label(name, 1)), name).toBe('animals');
    for (const name of ['Chair', 'Couch', 'Desk', 'Shelf'])
      expect(categoryOf(label(name, 1)), name).toBe('furniture');
    for (const name of ['Room', 'Kitchen', 'Wall', 'Plant'])
      expect(categoryOf(label(name, 1)), name).toBe('other');
  });

  it('shows no label whose index and name are not the model’s', () => {
    expect(categoryOf({ index: 92, text: 'Chair' })).toBe('furniture');
    expect(categoryOf({ index: 92, text: 'Sofa' })).toBeUndefined();
    expect(categoryOf({ index: 9999, text: 'Chair' })).toBeUndefined();
  });
});

describe('the suggestions of a photo', () => {
  const labels = [
    label('Person', 0.95),
    label('Chair', 0.9),
    label('Dog', 0.85),
    label('Room', 0.8),
    label('Couch', 0.7),
    label('Wall', 0.65),
    label('Shelf', 0.62),
    label('Plant', 0.59),
  ];

  it('show nothing about people until that category is switched on', () => {
    const shown = suggestionsOf(labels, DEFAULT_CATEGORIES).map((s) => s.text);
    expect(shown).toEqual(['Chair', 'Dog', 'Room', 'Couch', 'Wall']);
    expect(suggestionsOf(labels, all)[0]!.text).toBe('Person');
  });

  it('follow each category’s toggle', () => {
    const only = (category: keyof typeof all) =>
      suggestionsOf(labels, {
        furniture: false,
        animals: false,
        people: false,
        other: false,
        [category]: true,
      });
    expect(only('furniture').map((s) => s.text)).toEqual(['Chair', 'Couch', 'Shelf']);
    expect(only('animals').map((s) => s.text)).toEqual(['Dog']);
    expect(only('people').map((s) => s.text)).toEqual(['Person']);
    expect(only('other').map((s) => s.text)).toEqual(['Room', 'Wall']);
  });

  it('keep the threshold and at most five, most confident first, each label once', () => {
    const shown = suggestionsOf([...labels, label('Chair', 0.61)], all);
    expect(shown).toHaveLength(5);
    expect(shown.every((s) => s.confidence >= 0.6)).toBe(true);
    expect(shown.filter((s) => s.text === 'Chair')).toHaveLength(1);
    expect(suggestionsOf(labels, all, { most: 10 }).map((s) => s.text)).not.toContain('Plant');
  });

  it('offer the catalogue types a furniture label maps to', () => {
    const chair = suggestionsOf([label('Chair', 0.9)], all)[0]!;
    expect(chair.types).toEqual(['furniture.chair', 'garden.chair']);
    expect(suggestionsOf([label('Dog', 0.9)], all)[0]!.types).toEqual([]);
  });
});

describe('the category setting', () => {
  const memory = () => {
    const kept = new Map<string, string>();
    return {
      getItem: (key: string) => kept.get(key) ?? null,
      setItem: (key: string, value: string) => void kept.set(key, value),
    };
  };

  it('starts with the defaults and keeps what the user chose', () => {
    const store = memory();
    expect(readCategories(store)).toEqual(DEFAULT_CATEGORIES);
    writeCategories({ ...DEFAULT_CATEGORIES, people: true, other: false }, store);
    expect(readCategories(store)).toEqual({
      furniture: true,
      animals: true,
      people: true,
      other: false,
    });
  });

  it('stores the choice with its version', () => {
    const store = memory();
    writeCategories({ ...DEFAULT_CATEGORIES, people: true }, store);
    expect(JSON.parse(store.getItem(CATEGORIES_KEY) ?? 'null')).toEqual({
      v: CATEGORIES_VERSION,
      value: { ...DEFAULT_CATEGORIES, people: true },
    });
    store.setItem(
      CATEGORIES_KEY,
      JSON.stringify({ v: CATEGORIES_VERSION, value: { ...DEFAULT_CATEGORIES, people: 'yes' } }),
    );
    expect(readCategories(store)).toEqual(DEFAULT_CATEGORIES);
  });

  it('migrates a choice stored before it had a version, and falls back to the defaults for anything it cannot read', () => {
    const store = memory();
    store.setItem('my-home.suggestions.categories', '{"people":"yes","animals":false,"x":1}');
    expect(readCategories(store)).toEqual({ ...DEFAULT_CATEGORIES, animals: false });
    store.setItem('my-home.suggestions.categories', 'not json');
    expect(readCategories(store)).toEqual(DEFAULT_CATEGORIES);
    expect(readCategories(undefined)).toEqual(DEFAULT_CATEGORIES);
  });
});
