const OTHER = 'Other';

export function kindSection(types, kind) {
  const sorted = types
    .filter((type) => type.kind === kind)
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

const orNone = (promise) => promise.catch(() => []);

export async function shownSection(page, title, card) {
  const region = page.getByRole('region', { name: title });
  return {
    visible: await page.getByRole('heading', { level: 2, name: title }).isVisible(),
    groups: await orNone(region.getByRole('heading', { level: 3 }).allTextContents()),
    ids: await orNone(
      region.locator(card).evaluateAll((cards) => cards.map((c) => c.dataset.typeId)),
    ),
  };
}

export async function compared(page, types, kind, title, card) {
  const expected = kindSection(types, kind);
  if (types.length > 0 && expected.ids.length === 0) return undefined;
  const shown = await shownSection(page, title, card);
  return {
    ok: shown.visible && sectionShown(expected, shown),
    detail: types.length > 0 ? sectionDetail(expected, shown) : 'the catalogue could not be read',
  };
}
