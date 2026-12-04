// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SUGGESTION_CATEGORIES } from './categories';
import { CLASSIFIER_LABELS, CLASSIFIER_SHA256 } from './classifier';

const fetched = readFileSync(
  new URL('../../../../tools/android/fetch-classifier.sh', import.meta.url),
  'utf8',
);

describe('the classes of the object classifier', () => {
  it('belong to the model the build fetches, so another model fails here until the list follows', () => {
    expect(fetched).toContain(`sha256=${CLASSIFIER_SHA256}`);
    expect(CLASSIFIER_LABELS).toHaveLength(631);
  });

  it('put every class in exactly one category', () => {
    for (const [name, category] of CLASSIFIER_LABELS)
      expect(SUGGESTION_CATEGORIES, name).toContain(category);
  });

  it('name the furniture of the home as furniture', () => {
    const category = (name: string) => CLASSIFIER_LABELS.find(([known]) => known === name)?.[1];
    for (const name of [
      'Chair',
      'Couch',
      'Table',
      'Kitchen & dining room table',
      'Cabinetry',
      'Wardrobe',
      'Shelf',
      'Refrigerator',
      'Microwave oven',
      'Washing machine',
      'Toilet',
      'Bathtub',
      'Lamp',
    ])
      expect(category(name), name).toBe('furniture');
    expect(category('Person')).toBe('people');
    expect(category('Dog bed')).toBe('furniture');
    expect(category('Cat')).toBe('animals');
  });
});
