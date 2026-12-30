import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { scopeNames } from '../../test-fixtures/arbitraries';
import { propertyConfig } from '../../test-fixtures/property';
import {
  allowsScope,
  DEFAULT_SCOPES,
  formatScopeParam,
  parseScopeParam,
  Scope,
  ScopeList,
  ScopeName,
  scopeOf,
  SCOPE_NAMES,
  SCOPES,
} from './scopes';

describe('the scopes', () => {
  it('are each defined once, with a title, a sentence and a kind', () => {
    expect(SCOPES.map((s) => s.name)).toEqual(ScopeName.options);
    for (const scope of SCOPES) {
      expect(Scope.parse(scope)).toEqual(scope);
      expect(scope.title.length).toBeGreaterThan(0);
      expect(scope.description.endsWith('.')).toBe(true);
    }
    expect(scopeOf('home:read')?.kind).toBe('read');
    expect(scopeOf('home:write')).toBeUndefined();
  });

  it('default to reading the home', () => {
    expect(DEFAULT_SCOPES).toEqual(['home:read']);
    expect(parseScopeParam(undefined)).toEqual(['home:read']);
    expect(parseScopeParam('  ')).toEqual(['home:read']);
  });

  it('are read from and written to the space-separated OAuth parameter', () => {
    expect(parseScopeParam('home:read')).toEqual(['home:read']);
    expect(parseScopeParam('home:read  home:read')).toEqual(['home:read']);
    expect(parseScopeParam('home:read photos:read')).toBeUndefined();
    expect(formatScopeParam(['home:read'])).toBe('home:read');
  });

  it('are never granted as an empty list', () => {
    expect(ScopeList.safeParse([]).success).toBe(false);
    expect(ScopeList.parse(['home:read', 'home:read'])).toEqual(['home:read']);
  });

  it('allow a tool that needs none, and one that needs a granted scope', () => {
    expect(allowsScope([], null)).toBe(true);
    expect(allowsScope(['home:read'], 'home:read')).toBe(true);
    expect(allowsScope([], 'home:read')).toBe(false);
  });

  it('give every non-empty subset back from its parameter, in any order and spacing', async () => {
    await fc.assert(
      fc.property(
        scopeNames,
        fc.shuffledSubarray([...SCOPE_NAMES], { minLength: 1 }),
        fc.constantFrom(' ', '  ', '\t', '\n '),
        (names, shuffled, gap) => {
          expect(parseScopeParam(formatScopeParam(names))).toEqual(names);
          const spaced = `${gap}${[...shuffled, ...shuffled].join(gap)}${gap}`;
          expect(parseScopeParam(spaced)).toEqual(SCOPE_NAMES.filter((n) => shuffled.includes(n)));
        },
      ),
      propertyConfig(),
    );
  });

  it('are read from any parameter without throwing, as a non-empty known list or nothing', async () => {
    await fc.assert(
      fc.property(fc.oneof(fc.string(), scopeNames.map(formatScopeParam)), (value) => {
        const parsed = parseScopeParam(value);
        if (parsed === undefined) return;
        expect(parsed.length).toBeGreaterThan(0);
        expect(parsed.every((name) => SCOPE_NAMES.includes(name))).toBe(true);
      }),
      propertyConfig(),
    );
  });
});
