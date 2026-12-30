import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { describe, it } from 'node:test';
import { compared, kindSection, sectionShown } from './catalog-sections.mjs';

const type = (id, kind, name, category) => ({ id, kind, name, ...(category && { category }) });

const CATALOGUE = [
  type('fixture.radiator', 'fixtures', 'Radiator', 'Heating'),
  type('furniture.bed', 'furniture', 'Bed', 'Bed room'),
  type('fixture.outdoor-lamp', 'fixtures', 'Outdoor wall lamp', 'Facade'),
  type('fixture.downlight', 'fixtures', 'Downlight', 'Lighting'),
  type('garden.pergola', 'outdoor', 'Lean-to pergola', 'Patio'),
  type('garden.shrub', 'outdoor', 'Shrub', 'Plants'),
  type('fixture.door-canopy', 'fixtures', 'Door canopy', 'Facade'),
  type('garden.raised-bed', 'outdoor', 'Raised bed on legs', 'Plants'),
  type('fixture.outdoor-tap', 'fixtures', 'Outdoor tap', 'Facade'),
  type('window.casement', 'openings', 'Casement window'),
];

const FIXTURES = {
  groups: ['Facade', 'Heating', 'Lighting'],
  ids: [
    'fixture.door-canopy',
    'fixture.outdoor-tap',
    'fixture.outdoor-lamp',
    'fixture.radiator',
    'fixture.downlight',
  ],
};

const OUTDOOR = {
  groups: ['Patio', 'Plants'],
  ids: ['garden.pergola', 'garden.raised-bed', 'garden.shrub'],
};

const fakePage = (sections) => ({
  getByRole: (role, { name, level }) => {
    if (level === 2) return { isVisible: async () => name in sections };
    const shown = sections[name] ?? { groups: [], ids: [] };
    return {
      getByRole: () => ({ allTextContents: async () => shown.groups }),
      locator: () => ({ evaluateAll: async () => shown.ids }),
    };
  },
});

describe('the sections the catalogue page should show', () => {
  it('has every type of the kind, grouped by category and named in order, and no other kind', () => {
    assert.deepEqual(kindSection(CATALOGUE, 'fixtures'), FIXTURES);
    assert.deepEqual(kindSection(CATALOGUE, 'outdoor'), OUTDOOR);
  });

  it('follows new types and a new category without a change to the check', () => {
    const more = [
      ...CATALOGUE,
      type('fixture.smoke-detector', 'fixtures', 'Smoke detector', 'Safety'),
      type('fixture.ceiling-panel', 'fixtures', 'Ceiling panel', 'Lighting'),
      type('garden.fire-bowl', 'outdoor', 'Fire bowl', 'Patio'),
      type('garden.paling-edging', 'outdoor', 'Paling edging', 'Stone & wood'),
    ];
    assert.deepEqual(kindSection(more, 'fixtures'), {
      groups: ['Facade', 'Heating', 'Lighting', 'Safety'],
      ids: [
        ...FIXTURES.ids.slice(0, 4),
        'fixture.ceiling-panel',
        'fixture.downlight',
        'fixture.smoke-detector',
      ],
    });
    assert.deepEqual(kindSection(more, 'outdoor'), {
      groups: ['Patio', 'Plants', 'Stone & wood'],
      ids: ['garden.fire-bowl', ...OUTDOOR.ids, 'garden.paling-edging'],
    });
  });

  it('puts a type without a category under Other, as the page does', () => {
    const section = kindSection(
      [...CATALOGUE, type('fixture.vent', 'fixtures', 'Vent')],
      'fixtures',
    );
    assert.deepEqual(section.groups, ['Facade', 'Heating', 'Lighting', 'Other']);
    assert.equal(section.ids.at(-1), 'fixture.vent');
  });

  it('passes only the exact section: a missing, extra or reordered card or group fails', () => {
    const expected = kindSection(CATALOGUE, 'fixtures');
    const shown = FIXTURES;
    assert.equal(sectionShown(expected, shown), true);
    assert.equal(sectionShown(expected, { ...shown, ids: shown.ids.slice(1) }), false);
    assert.equal(sectionShown(expected, { ...shown, ids: [...shown.ids, 'furniture.bed'] }), false);
    assert.equal(sectionShown(expected, { ...shown, ids: [...shown.ids].reverse() }), false);
    assert.equal(sectionShown(expected, { ...shown, groups: ['Heating', 'Lighting'] }), false);
    assert.equal(sectionShown(expected, { ...shown, groups: [...shown.groups, 'Safety'] }), false);
  });

  it("compares the page's regions with the catalogue, and fails a hidden heading", async () => {
    const page = fakePage({ Fixtures: FIXTURES, Outdoor: OUTDOOR });
    assert.equal((await compared(page, CATALOGUE, 'fixtures', 'Fixtures', 'a')).ok, true);
    assert.equal((await compared(page, CATALOGUE, 'outdoor', 'Outdoor', 'a')).ok, true);
    const hidden = fakePage({ Fixtures: FIXTURES });
    assert.equal((await compared(hidden, CATALOGUE, 'outdoor', 'Outdoor', 'a')).ok, false);
  });

  it('skips a kind the catalogue has none of, but fails when the catalogue could not be read', async () => {
    const page = fakePage({});
    const furnitureOnly = CATALOGUE.filter((t) => t.kind === 'furniture');
    assert.equal(await compared(page, furnitureOnly, 'outdoor', 'Outdoor', 'a'), undefined);
    const unread = await compared(page, [], 'outdoor', 'Outdoor', 'a');
    assert.deepEqual(unread, { ok: false, detail: 'the catalogue could not be read' });
  });

  it('is what the catalogue check compares with, not lists or counts in its source', async () => {
    const source = await readFile(new URL('./catalog-smoke.mjs', import.meta.url), 'utf8');
    assert.match(source, /sections\.compared\(page, types, 'fixtures', 'Fixtures', CARD\)/);
    assert.match(source, /sections\.compared\(page, types, 'outdoor', 'Outdoor', CARD\)/);
    assert.doesNotMatch(
      source,
      /'Heating,Lighting'|Cards\.length === |startsWith\('garden\.'\)\),/,
    );
  });
});
