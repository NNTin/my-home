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
  kind: CatalogKind;
  title: string;
  groups: CatalogGroup[];
}

export function matches(type: DescribedType, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (q === '') return true;
  return [type.name, type.description, type.id, type.category ?? ''].some((text) =>
    text.toLowerCase().includes(q),
  );
}

export function catalogSections(types: readonly DescribedType[], query = ''): CatalogSection[] {
  const found = types.filter((t) => matches(t, query));
  return (Object.keys(KIND_TITLES) as CatalogKind[]).flatMap((kind): CatalogSection[] => {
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
}

export const usesText = (n: number) => `${n} ${n === 1 ? 'use' : 'uses'}`;
