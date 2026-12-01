import { z } from 'zod';

export const ScopeKind = z.enum(['read', 'write']);
export type ScopeKind = z.infer<typeof ScopeKind>;

export const ScopeName = z.enum(['home:read']);
export type ScopeName = z.infer<typeof ScopeName>;

export const Scope = z.strictObject({
  name: ScopeName,
  title: z.string(),
  description: z.string(),
  kind: ScopeKind,
});
export type Scope = z.infer<typeof Scope>;

export const SCOPES: readonly Scope[] = [
  {
    name: 'home:read',
    title: 'Read the home',
    description:
      'The house with its levels, apartments, rooms, walls, windows and doors, the catalogue, the furniture and the notes.',
    kind: 'read',
  },
];

export const SCOPE_NAMES: readonly ScopeName[] = SCOPES.map((scope) => scope.name);

export const DEFAULT_SCOPES: readonly ScopeName[] = ['home:read'];

export const scopeOf = (name: string): Scope | undefined => SCOPES.find((s) => s.name === name);

export const ScopeList = z
  .array(ScopeName)
  .min(1, 'Choose at least one scope')
  .transform((names) => SCOPE_NAMES.filter((name) => names.includes(name)));
export type ScopeList = z.infer<typeof ScopeList>;

export function parseScopeParam(value: string | undefined): ScopeName[] | undefined {
  const names = (value ?? '').split(/\s+/).filter((name) => name !== '');
  if (names.length === 0) return [...DEFAULT_SCOPES];
  const parsed = ScopeList.safeParse(names);
  return parsed.success ? parsed.data : undefined;
}

export const formatScopeParam = (names: readonly ScopeName[]): string => names.join(' ');

export const allowsScope = (granted: readonly string[], needed: ScopeName | null): boolean =>
  needed === null || granted.includes(needed);
