import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { describe, it } from 'node:test';
import { fixturesSection, sectionShown } from './catalog-sections.mjs';

const type = (id, kind, name, category) => ({ id, kind, name, ...(category && { category }) });

const CATALOGUE = [
  type('fixture.radiator', 'fixtures', 'Radiator', 'Heating'),
  type('furniture.bed', 'furniture', 'Bed', 'Bed room'),
  type('fixture.outdoor-lamp', 'fixtures', 'Outdoor wall lamp', 'Facade'),
  type('fixture.downlight', 'fixtures', 'Downlight', 'Lighting'),
  type('garden.pergola', 'outdoor', 'Lean-to pergola', 'Patio'),
  type('fixture.door-canopy', 'fixtures', 'Door canopy', 'Facade'),
  type('fixture.outdoor-tap', 'fixtures', 'Outdoor tap', 'Facade'),
  type('window.casement', 'openings', 'Casement window'),
];

const SHOWN = {
  groups: ['Facade', 'Heating', 'Lighting'],
  ids: [
    'fixture.door-canopy',
    'fixture.outdoor-tap',
    'fixture.outdoor-lamp',
    'fixture.radiator',
    'fixture.downlight',
  ],
};

describe('the Fixtures section the catalogue page should show', () => {
  it('has every fixture type, grouped by category and named in order, and no other kind', () => {
    assert.deepEqual(fixturesSection(CATALOGUE), SHOWN);
  });

  it('follows a new category and new fixture types without a change to the check', () => {
    const more = [
      ...CATALOGUE,
      type('fixture.smoke-detector', 'fixtures', 'Smoke detector', 'Safety'),
      type('fixture.ceiling-panel', 'fixtures', 'Ceiling panel', 'Lighting'),
    ];
    assert.deepEqual(fixturesSection(more), {
      groups: ['Facade', 'Heating', 'Lighting', 'Safety'],
      ids: [
        ...SHOWN.ids.slice(0, 4),
        'fixture.ceiling-panel',
        'fixture.downlight',
        'fixture.smoke-detector',
      ],
    });
  });

  it('puts a fixture without a category under Other, as the page does', () => {
    const section = fixturesSection([...CATALOGUE, type('fixture.vent', 'fixtures', 'Vent')]);
    assert.deepEqual(section.groups, ['Facade', 'Heating', 'Lighting', 'Other']);
    assert.equal(section.ids.at(-1), 'fixture.vent');
  });

  it('passes only the exact section: a missing, extra or reordered card or group fails', () => {
    const expected = fixturesSection(CATALOGUE);
    assert.equal(sectionShown(expected, SHOWN), true);
    assert.equal(sectionShown(expected, { ...SHOWN, ids: SHOWN.ids.slice(1) }), false);
    assert.equal(sectionShown(expected, { ...SHOWN, ids: [...SHOWN.ids, 'furniture.bed'] }), false);
    assert.equal(sectionShown(expected, { ...SHOWN, ids: [...SHOWN.ids].reverse() }), false);
    assert.equal(sectionShown(expected, { ...SHOWN, groups: ['Heating', 'Lighting'] }), false);
    assert.equal(sectionShown(expected, { ...SHOWN, groups: [...SHOWN.groups, 'Safety'] }), false);
  });

  it('fails when the catalogue could not be read, rather than passing an empty section', () => {
    assert.equal(sectionShown(fixturesSection([]), { groups: [], ids: [] }), false);
  });

  it('is what the catalogue check compares with, not a list of categories in its source', async () => {
    const source = await readFile(new URL('./catalog-smoke.mjs', import.meta.url), 'utf8');
    assert.match(source, /sections\.fixturesSection\(/);
    assert.match(source, /sections\.sectionShown\(expected, \{ groups, ids: fixtureCards \}\)/);
    assert.doesNotMatch(source, /'Heating,Lighting'|fixtureCards\.length === \d/);
  });
});
