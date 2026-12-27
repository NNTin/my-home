import type { CatalogKind, DescribedType } from '@my-home/shared';

export const KIND_TITLES: Record<CatalogKind, string> = {
  openings: 'Windows & doors',
  furniture: 'Furniture',
  fixtures: 'Fixtures',
  outdoor: 'Outdoor',
};

export interface CatalogGroup {
  name?: string;
  types: DescribedType[];
}

export interface CatalogSection {
  kind: CatalogKind | 'described';
  title: string;
  groups: CatalogGroup[];
}

export const DESCRIBED_TITLE = 'Mentioned in the description';

export function matchOf(type: DescribedType, query: string): 'named' | 'described' | undefined {
  const q = query.trim().toLowerCase();
  if (q === '') return 'named';
  const has = (text: string) => text.toLowerCase().includes(q);
  if ([type.name, type.id, type.category ?? ''].some(has)) return 'named';
  return has(type.description) ? 'described' : undefined;
}

export function catalogSections(types: readonly DescribedType[], query = ''): CatalogSection[] {
  const found = types.filter((t) => matchOf(t, query) === 'named');
  const described = types
    .filter((t) => matchOf(t, query) === 'described')
    .sort((a, b) => a.name.localeCompare(b.name));
  const sections = (Object.keys(KIND_TITLES) as CatalogKind[]).flatMap((kind): CatalogSection[] => {
    const ofKind = found.filter((t) => t.kind === kind);
    if (ofKind.length === 0) return [];
    if (kind === 'openings')
      return [{ kind, title: KIND_TITLES[kind], groups: [{ types: ofKind }] }];
    const sorted = [...ofKind].sort(
      (a, b) =>
        (a.category ?? 'Other').localeCompare(b.category ?? 'Other') ||
        a.name.localeCompare(b.name),
    );
    const groups: CatalogGroup[] = [];
    for (const type of sorted) {
      const name = type.category ?? 'Other';
      const last = groups.at(-1);
      if (last?.name === name) last.types.push(type);
      else groups.push({ name, types: [type] });
    }
    return [{ kind, title: KIND_TITLES[kind], groups }];
  });
  return described.length === 0
    ? sections
    : [...sections, { kind: 'described', title: DESCRIBED_TITLE, groups: [{ types: described }] }];
}

export const usesText = (n: number) => `${n} ${n === 1 ? 'use' : 'uses'}`;
