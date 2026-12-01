import { describe, expect, it } from 'vitest';
import {
  allowsScope,
  DEFAULT_SCOPES,
  formatScopeParam,
  parseScopeParam,
  Scope,
  ScopeList,
  ScopeName,
  scopeOf,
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
});
