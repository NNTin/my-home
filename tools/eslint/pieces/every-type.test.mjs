import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { linting } from './testing.mjs';

const lint = linting('every-type');
const web = fileURLToPath(new URL('../../../apps/web/src', import.meta.url));
const TEST = `${web}/catalog/properties.test.ts`;

const THE_LIST_OF_TYPES_NOT_FIXED_YET = `
import type { Property } from './properties';

export const UNFIXED: Readonly<Record<string, readonly Property[]>> = {
  'window.casement': ['inside'],
  'furniture.chair': ['dimensions'],
  'garden.bin': ['inside', 'dimensions'],
};
`;

const A_TEST_OVER_A_LIST_KEPT_BY_HAND = `
const TYPES = ['furniture.sofa', 'furniture.bed'];
describe.each(TYPES)('%s over its parameter range', (id) => {
  it.skipIf(id === TYPES[0])('inside', () => {});
});
`;

const A_TEST_OVER_PART_OF_THE_CATALOGUE = `
describe.each(catalog.types.filter((type) => type.family !== 'garden').map((type) => [type.id, type]))(
  '%s over its parameter range',
  () => {},
);
`;

describe('pieces/every-type', () => {
  it('fails the list of types that broke a property, which this very test had while they were fixed', () => {
    const messages = lint(THE_LIST_OF_TYPES_NOT_FIXED_YET, `${web}/test/pieces/unfixed.ts`);
    assert.equal(messages.length, 3);
    assert.match(messages[0], /^"window\.casement" is named in the property test/);
    assert.match(
      messages[0],
      /`allowance` on the type in packages\/shared\/src\/catalog\/definitions/,
    );
  });

  it('fails a test over a list kept by hand, and a type that is skipped', () => {
    const messages = lint(A_TEST_OVER_A_LIST_KEPT_BY_HAND, TEST);
    assert.equal(messages.filter((m) => /is named in the property test/.test(m)).length, 2);
    assert.equal(messages.filter((m) => /^\.skipIf in the property test/.test(m)).length, 1);
    assert.equal(
      messages.filter((m) => /describe\.each over catalog\.types itself/.test(m)).length,
      1,
    );
  });

  it('fails a test over a part of the catalogue', () => {
    const messages = lint(A_TEST_OVER_PART_OF_THE_CATALOGUE, TEST);
    assert.equal(messages.filter((m) => /not over a part of it/.test(m)).length, 2);
  });

  it('passes the property test and its support as they are', () => {
    assert.deepEqual(lint(readFileSync(TEST, 'utf8'), TEST), []);
    for (const file of ['cases', 'contact', 'extent', 'monotone', 'properties'])
      assert.deepEqual(
        lint(
          readFileSync(`${web}/test/pieces/${file}.ts`, 'utf8'),
          `${web}/test/pieces/${file}.ts`,
        ),
        [],
        file,
      );
  });
});
