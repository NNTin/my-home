import * as fc from 'fast-check';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { seedArb } from '../../test-fixtures/arbitraries';
import { propertyConfig } from '../../test-fixtures/property';
import {
  canonicalSeed,
  formatSeed,
  HomeSeed,
  normalizeSeed,
  seedIssues,
  type SeedPlacement,
} from './home-seed';
import { HomeModel } from './home-model';

const home = HomeModel.parse(
  JSON.parse(readFileSync(new URL('../../test-fixtures/mock-home.json', import.meta.url), 'utf8')),
);
const seeds = seedArb(home);

const shuffled = (seed: HomeSeed) =>
  fc
    .record({
      placements: fc.shuffledSubarray(seed.placements, { minLength: seed.placements.length }),
      openingOverrides: fc.shuffledSubarray(seed.openingOverrides, {
        minLength: seed.openingOverrides.length,
      }),
      notes: fc.shuffledSubarray(seed.notes, { minLength: seed.notes.length }),
    })
    .map((lists) => ({
      ...seed,
      ...lists,
      placements: lists.placements.map((p) => ({
        ...p,
        params: Object.fromEntries(Object.entries(p.params).reverse()),
      })),
    }));

const withDefaults = (p: SeedPlacement): SeedPlacement =>
  p.mounting === undefined && p.elevation === undefined
    ? { ...p, mounting: 'floor', elevation: 0 }
    : p;

describe('any seed', () => {
  it('fits its home: the generator makes valid seeds', async () => {
    await fc.assert(
      fc.property(seeds, (seed) => {
        expect(seedIssues(seed, home)).toEqual([]);
      }),
      propertyConfig(),
    );
  });

  it('has one canonical form, whatever the order of its lists and params', async () => {
    await fc.assert(
      fc.property(
        seeds.chain((seed) => fc.tuple(fc.constant(seed), shuffled(seed))),
        ([seed, mixed]) => {
          const canonical = canonicalSeed(seed);
          expect(canonicalSeed(canonical)).toEqual(canonical);
          expect(formatSeed(mixed)).toBe(formatSeed(seed));
          expect(HomeSeed.parse(JSON.parse(formatSeed(seed)))).toEqual(canonical);
        },
      ),
      propertyConfig(),
    );
  });

  it('normalises once, and floor at 0 is the same as leaving them out', async () => {
    await fc.assert(
      fc.property(seeds, (seed) => {
        const normal = normalizeSeed(seed);
        expect(normalizeSeed(normal)).toEqual(normal);
        const spelled = { ...seed, placements: seed.placements.map(withDefaults) };
        expect(formatSeed(spelled)).toBe(formatSeed(seed));
      }),
      propertyConfig(),
    );
  });

  it('refuses a duplicated id, naming it and both places, and seedIssues reports it there', async () => {
    const lists = ['placements', 'openingOverrides', 'notes'] as const;
    await fc.assert(
      fc.property(
        seeds.filter(
          (s) => s.placements.length > 0 && s.openingOverrides.length > 0 && s.notes.length > 0,
        ),
        fc.constantFrom(...lists),
        fc.nat(),
        (seed, list, pick) => {
          const items: readonly unknown[] = seed[list];
          const at = pick % items.length;
          const copied = { ...seed, [list]: [...items, items[at]] };
          const key = list === 'openingOverrides' ? 'useId' : 'id';
          const parsed = HomeSeed.safeParse(copied);
          expect(parsed.success).toBe(false);
          const issue = parsed.error?.issues.find((i) => i.path[0] === list);
          expect(issue?.path).toEqual([list, items.length, key]);
          expect(issue?.message).toMatch(
            new RegExp(`${list}\\[${at}\\] and ${list}\\[${items.length}\\]`),
          );
          const valid = HomeSeed.parse(seed);
          const duplicated = { ...valid, [list]: [...valid[list], valid[list][at]] };
          expect(seedIssues(duplicated, home).map((i) => i.path)).toContain(
            `${list}[${items.length}].${key}`,
          );
        },
      ),
      propertyConfig(),
    );
  });
});
