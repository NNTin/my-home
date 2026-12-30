const OTHER = 'Other';

export function fixturesSection(types) {
  const sorted = types
    .filter((type) => type.kind === 'fixtures')
    .map((type) => ({ id: type.id, name: type.name, category: type.category ?? OTHER }))
    .sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));
  return {
    groups: [...new Set(sorted.map((type) => type.category))],
    ids: sorted.map((type) => type.id),
  };
}

const same = (a, b) => a.length === b.length && a.every((item, i) => item === b[i]);

export function sectionShown(expected, shown) {
  return (
    expected.ids.length > 0 && same(shown.groups, expected.groups) && same(shown.ids, expected.ids)
  );
}

export const sectionDetail = (expected, shown) =>
  `${shown.groups.join(', ')}; ${shown.ids.join(', ')}` +
  ` (the catalogue: ${expected.groups.join(', ')}; ${expected.ids.join(', ')})`;

export const catalogueTypes = (page) =>
  page
    .evaluate(async () => (await (await fetch('/api/catalog/types')).json()).items)
    .catch(() => []);
