import { catalog, defaultParams, type CatalogType } from '@my-home/shared';
import { describe, expect, it } from 'vitest';
import { casesOf, seededCase, type PieceCase } from '../test/pieces/cases';
import { shrinkingOf } from '../test/pieces/monotone';
import { findingsOf, PROPERTIES, type Finding, type Property } from '../test/pieces/properties';
import { pieces } from './registry';

interface Failure extends Finding {
  in: PieceCase;
}

const SHOWN = 5;

function failuresOf(type: CatalogType): Failure[] {
  const module = pieces.get(type.id)!;
  const sized = casesOf(type);
  return [
    ...sized.flatMap((c) => findingsOf(type, module, c).map((finding) => ({ ...finding, in: c }))),
    ...shrinkingOf(type, module).map((finding) => ({ ...finding, in: sized[0]! })),
  ];
}

function changed(type: CatalogType, { values }: PieceCase) {
  const defaults = defaultParams(type);
  return Object.fromEntries(Object.entries(values).filter(([key, v]) => defaults[key] !== v));
}

const told = (type: CatalogType, property: Property, failures: Failure[]) =>
  [
    `${type.id} breaks "${property}" in ${new Set(failures.map((f) => f.in)).size} cases, the first ${Math.min(SHOWN, failures.length)}:`,
    ...failures
      .slice(0, SHOWN)
      .map(
        (f) =>
          `  ${f.what}\n    case: ${f.in.name}\n    values, where not the default: ${JSON.stringify(changed(type, f.in))}\n    context: ${JSON.stringify(f.in.ctx)}`,
      ),
    'A reach that is meant is an `allowance` on the type in packages/shared/src/catalog/definitions, with its reason (docs/adding-piece-type.md).',
  ].join('\n');

describe.each(catalog.types.map((type) => [type.id, type] as const))(
  '%s over its parameter range',
  (_id, type) => {
    let all: Failure[] | undefined;
    it.each(PROPERTIES)('%s', (property) => {
      all ??= failuresOf(type);
      const failures = all.filter((f) => f.property === property);
      expect(failures.length, told(type, property, failures)).toBe(0);
    });
  },
);

describe('the cases of the property test', () => {
  it.each(catalog.types.map((type) => [type.id, type] as const))(
    '%s: the same cases every run, and a seed gives its case again',
    (_id, type) => {
      const cases = casesOf(type);
      expect(casesOf(type)).toEqual(cases);
      expect(cases[0]!.name).toBe('default');
      expect(cases.length).toBeLessThanOrEqual(400);
      const seeded = cases.filter((c) => / seed \d+$/.test(c.name));
      expect(seeded.length).toBeGreaterThanOrEqual(64);
      for (const c of seeded) {
        const [kind, , seed] = c.name.split(' ');
        expect(seededCase(type, kind as 'corner' | 'random', Number(seed))).toEqual(c);
      }
    },
  );
});
