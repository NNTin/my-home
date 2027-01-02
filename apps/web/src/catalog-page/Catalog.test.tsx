import { catalog, finishes } from '@my-home/shared';
import { catalogListing } from '@my-home/shared/catalog-listing';
import { finishListing } from '@my-home/shared/finish-listing';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeApi } from '../test/fakeApi';
import { stubScreen } from '../test/screen';
import CatalogPage from './CatalogPage';
import { listedFinishes, surfacesText } from './Finishes';
import { catalogSections } from './sections';

const renderThumbnail = vi.hoisted(() =>
  vi.fn(() => Promise.resolve(new Blob(['png'], { type: 'image/png' }))),
);
vi.mock('./renderThumbnail', () => ({ renderThumbnail, THUMBNAIL_SIZE: 256 }));

const section = (name: string) => within(screen.getByRole('region', { name }));
const search = () => screen.getByRole('searchbox', { name: 'Search the catalogue' });

beforeEach(() => {
  URL.createObjectURL = vi.fn((blob: Blob) => `blob:${blob.size}`);
});

afterEach(() => {
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

describe('catalogSections', () => {
  it('groups by kind, openings in catalogue order, the placed kinds by category, then name', () => {
    const sections = catalogSections(catalogListing.types);
    expect(sections.map((s) => s.title)).toEqual([
      'Windows & doors',
      'Furniture',
      'Fixtures',
      'Outdoor',
    ]);
    expect(sections[0]!.groups.map((g) => g.types.map((t) => t.id))).toEqual([
      catalog.types.filter((t) => t.kind === 'openings').map((t) => t.id),
    ]);
    expect(sections[1]!.groups.map((g) => [g.name, g.types.map((t) => t.name)])).toEqual([
      [
        'Bath room',
        [
          'Corner bathtub',
          'Laundry hamper',
          'Mirror cabinet',
          'Tiled corner',
          'Tiled ledge',
          'Walk-in shower',
          'Wall fitting',
          'Wall-hung toilet',
          'Washbasin cabinet',
          'Washing machine',
          'Wooden trolley',
        ],
      ],
      ['Bed room', ['Bed', 'Chest of drawers', 'Desk lamp', 'Wardrobe']],
      ['Corridor', ['Shoe cabinet', 'Shoe rack']],
      ['Dining', ['Chair', 'Dining table', 'Round table']],
      ['Facade', ['Satellite dish']],
      [
        'Infrastructure',
        [
          'Automation board',
          'Backup shelf',
          'Cable tray',
          'Network cabinet',
          'Router shelf',
          'Screen wall',
          'Server rack',
          'Storage array',
          'UPS',
        ],
      ],
      [
        'Kitchen',
        [
          'Base cabinet run',
          'Fridge-freezer',
          'Microwave',
          'Storage shelf with bins',
          'Tall cabinet',
          'Wall cabinet',
          'Wall shelf',
        ],
      ],
      ['Library', ['Bookshelf']],
      [
        'Living room',
        [
          'Armchair',
          'Corner sofa',
          'Display cabinet',
          'Floor lamp',
          'Nesting coffee tables',
          'Rug or mat',
          'Screen',
          'Sofa',
          'Speaker',
          'TV lowboard',
        ],
      ],
      ['Meeting room', ['Conference table']],
      ['Office', ['Laptop']],
      [
        'Pets',
        [
          'Cat tree',
          'Drinking fountain',
          'Food bowls',
          'Litter box',
          'Radiator bed',
          'Wall scratching mat',
        ],
      ],
      ['Plants', ['House plant']],
      ['Reception', ['Coat rack', 'Reception counter']],
      ['Walls', ['Picture', 'Switch or socket']],
      [
        'Work room',
        [
          '3D printer',
          'Cube tower with inserts',
          'Desk',
          'EMEET PIXY webcam',
          'Hutch with LED strip',
          'Low cabinet with LED strip',
          'Monitor riser',
          'Open cube tower',
          'PC tower',
          'Storage tray',
        ],
      ],
      ['Workshop', ['Tool cabinet', 'Workbench']],
    ]);
    expect(sections[2]!.groups.map((g) => [g.name, g.types.map((t) => t.id)])).toEqual([
      ['Facade', ['fixture.door-canopy', 'fixture.outdoor-tap', 'fixture.outdoor-lamp']],
      ['Heating', ['fixture.radiator']],
      ['Lighting', ['fixture.ceiling-panel', 'fixture.downlight']],
      ['Safety', ['fixture.smoke-detector']],
    ]);
    expect(sections[3]!.groups.map((g) => [g.name, g.types.map((t) => t.name)])).toEqual([
      [
        'Garden',
        [
          'Bin enclosure',
          'Bird feeder post',
          'Bird house',
          'Cantilever parasol',
          'Deck box',
          'Dustbin',
          'Fire bowl',
          'Paling edging',
          'Thermo-composter',
          'Wheelie bin',
        ],
      ],
      ['Patio', ['Garden bench', 'Garden chair', 'Garden table', 'Lean-to pergola']],
      ['Plants', ['Hedge', 'Ornamental grass', 'Planter', 'Raised bed on legs', 'Shrub', 'Tree']],
      [
        'Stone & wood',
        ['Brick pillar', 'Concrete kerb', 'Dry-stone pile', 'Log', 'Stepping stone'],
      ],
    ]);
  });

  it('searches names, descriptions, type ids and categories, in any case', () => {
    const ids = (q: string) =>
      catalogSections(catalogListing.types, q).flatMap((s) =>
        s.groups.flatMap((g) => g.types.map((t) => t.id)),
      );
    expect(ids('CASEMENT')).toEqual(['window.casement']);
    expect(ids('gate.swing')).toEqual(['gate.swing']);
    expect(ids('dining')).toEqual(['furniture.chair', 'furniture.dining-table', 'furniture.table']);
    expect(ids('  ')).toHaveLength(catalog.types.length);
    expect(ids('nothing like this')).toEqual([]);
    const described = catalogListing.get('furniture.desk')!;
    const word = described.description.split(' ').at(-1)!.replace(/\W/g, '');
    expect(ids(word.toUpperCase())).toContain('furniture.desk');
  });

  it('lists name, id and category matches first, and description-only matches in a last section', () => {
    const sections = catalogSections(catalogListing.types, 'bed');
    const ids = sections.flatMap((s) => s.groups.flatMap((g) => g.types.map((t): string => t.id)));
    const last = sections.at(-1);
    expect(last?.title).toBe('Mentioned in the description');
    const described = last?.groups.flatMap((g) => g.types) ?? [];
    expect(described.map((t) => t.id)).toContain('garden.kerb');
    expect(ids.indexOf('furniture.bed')).toBeLessThan(ids.indexOf('garden.kerb'));
    for (const type of described) {
      expect([type.name, type.id, type.category ?? ''].join(' ').toLowerCase()).not.toContain(
        'bed',
      );
      expect(type.description.toLowerCase()).toContain('bed');
    }
    expect(sections.filter((s) => s.kind === 'described')).toHaveLength(1);
  });
});

describe('CatalogPage', () => {
  it('lists every type by kind with its uses, as links to its page', async () => {
    window.history.replaceState(null, '', '/catalog?home=mock-home&walk=first');
    fakeApi({ usage: { 'window.casement': 14, 'furniture.bed': 1 } });
    render(<CatalogPage />);

    expect(screen.getByRole('heading', { level: 1, name: 'Catalogue' })).toBeInTheDocument();
    expect(screen.getByRole('banner')).toContainElement(search());
    expect(screen.getByRole('main')).toBeInTheDocument();
    expect(document.title).toBe('Catalogue · my-home');
    expect(screen.getByRole('link', { name: '← Home' })).toHaveAttribute(
      'href',
      '/?home=mock-home',
    );
    expect(section('Windows & doors').getAllByText('…').length).toBeGreaterThan(0);
    const casement = await screen.findByRole('link', { name: 'Casement window, 14 uses' });
    expect(casement).toHaveAttribute('href', '/catalog/openings/window.casement?home=mock-home');
    expect(casement).toHaveAccessibleDescription(
      catalogListing.get('window.casement')!.description,
    );
    expect(section('Furniture').getByRole('link', { name: 'Bed, 1 use' })).toHaveAttribute(
      'href',
      '/catalog/furniture/furniture.bed?home=mock-home',
    );
    expect(screen.getByRole('link', { name: 'Desk, 0 uses' })).toBeInTheDocument();
    expect(section('Windows & doors').getAllByRole('link')).toHaveLength(
      catalog.types.filter((t) => t.kind === 'openings').length,
    );
    expect(
      section('Furniture')
        .getAllByRole('heading', { level: 3 })
        .map((h) => h.textContent),
    ).toEqual([
      'Bath room',
      'Bed room',
      'Corridor',
      'Dining',
      'Facade',
      'Infrastructure',
      'Kitchen',
      'Library',
      'Living room',
      'Meeting room',
      'Office',
      'Pets',
      'Plants',
      'Reception',
      'Walls',
      'Work room',
      'Workshop',
    ]);
    expect(section('Fixtures').getByRole('link', { name: 'Downlight, 0 uses' })).toHaveAttribute(
      'href',
      '/catalog/fixtures/fixture.downlight?home=mock-home',
    );
    expect(
      section('Fixtures')
        .getAllByRole('heading', { level: 3 })
        .map((h) => h.textContent),
    ).toEqual(['Facade', 'Heating', 'Lighting', 'Safety']);
  });

  it('filters as you type', async () => {
    fakeApi();
    render(<CatalogPage />);
    fireEvent.input(search(), { target: { value: 'Bed' } });
    expect(screen.queryByRole('region', { name: 'Windows & doors' })).not.toBeInTheDocument();
    expect(
      section('Furniture')
        .getAllByRole('link')
        .map((l) => l.dataset.typeId),
    ).toEqual([
      'furniture.bed',
      'furniture.chest-of-drawers',
      'furniture.desk-lamp',
      'furniture.wardrobe',
      'furniture.radiator-bed',
    ]);
    const regions = screen.getAllByRole('region').map((r) => r.getAttribute('aria-labelledby'));
    expect(regions.at(-1)).toBe('kind-described');
    expect(
      section('Mentioned in the description')
        .getAllByRole('link')
        .map((l) => l.dataset.typeId),
    ).toEqual(expect.arrayContaining(['furniture.corner-sofa', 'furniture.cat-tree']));
    fireEvent.input(search(), { target: { value: 'xyz' } });
    expect(screen.getByText('Nothing matches “xyz”.')).toBeInTheDocument();
    fireEvent.input(search(), { target: { value: '' } });
    expect(document.querySelectorAll('[data-type-id]')).toHaveLength(catalog.types.length);
  });

  it('hides the counts with a notice when the api fails, and still works', async () => {
    fakeApi({ usage: 'error' });
    render(<CatalogPage />);
    expect(await screen.findByText(/number of uses is not available/)).toBeInTheDocument();
    expect(screen.queryByText('…')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Casement window' })).toBeInTheDocument();
  });

  it('shows no emoji while the thumbnail is rendered, one renderer for every card', async () => {
    fakeApi();
    render(<CatalogPage />);
    const bed = screen.getByRole('link', { name: /^Bed/ });
    expect(bed.querySelector('img')).toBeNull();
    expect(bed.querySelector('.catalog-thumb')).toBeEmptyDOMElement();
    await vi.waitFor(() => expect(bed.querySelector('img')).toHaveAttribute('src', 'blob:3'));
    expect(screen.getByRole('link', { name: /^Bed/ })).toHaveAccessibleName(/^Bed/);
    expect(document.querySelectorAll('canvas')).toHaveLength(0);
  });

  it('lists the finishes of the library with their source and licence', () => {
    fakeApi();
    render(<CatalogPage />);
    const cards = section('Finishes').getAllByRole('listitem');
    expect(cards.map((c) => c.dataset.finishId)).toEqual(finishes.finishes.map((f) => f.id));
    const lawn = within(cards.find((c) => c.dataset.finishId === 'grass.lawn')!);
    expect(lawn.getByText('Lawn')).toBeInTheDocument();
    expect(lawn.getByText('grass.lawn')).toBeInTheDocument();
    expect(lawn.getByText(/For the ground · one repeat covers 1.4 m/)).toBeInTheDocument();
    expect(lawn.getByRole('link', { name: 'ambientCG · Grass004' })).toHaveAttribute(
      'href',
      'https://ambientcg.com/a/Grass004',
    );
    expect(lawn.getByText(/licence CC0-1.0/)).toBeInTheDocument();
    const paint = within(cards.find((c) => c.dataset.finishId === 'paint.plain')!);
    expect(paint.getByText('A plain colour: no texture')).toBeInTheDocument();
    expect(paint.getByText(/For walls, ceilings and facades · can be tinted/)).toBeInTheDocument();
    for (const finish of finishListing.filter((f) => f.texture)) {
      const card = within(cards.find((c) => c.dataset.finishId === finish.id)!);
      expect(card.getByRole('link')).toHaveAttribute('href', finish.source!.url);
      expect(card.getByText(/licence CC0-1.0/)).toBeInTheDocument();
    }
  });

  it('shows a finish’s colour map in this device’s size, and a tint for a plain or relief-only one', () => {
    fakeApi();
    const { unmount } = render(<CatalogPage />);
    const swatch = (id: string) =>
      document.querySelector<HTMLElement>(`[data-finish-id="${id}"] .finish-swatch`)!;
    expect(swatch('tile.oak-look').querySelector('img')!.getAttribute('src')).toMatch(
      /tile-oak-look\/color-1024\.webp$/,
    );
    expect(swatch('tile.oak-look').querySelector('img')).toHaveAttribute('loading', 'lazy');
    expect(swatch('paint.plain').querySelector('img')).toBeNull();
    expect(swatch('paint.plain').style.background).toBe('rgb(242, 239, 232)');
    expect(swatch('render.facade').querySelector('img')).toBeNull();
    unmount();
    stubScreen('portrait');
    render(<CatalogPage />);
    const images = [...document.querySelectorAll('.finish-swatch img')].map((i) =>
      i.getAttribute('src'),
    );
    expect(images.length).toBeGreaterThan(5);
    expect(images.every((src) => /color-512\.webp$/.test(src!))).toBe(true);
  });

  it('searches the finishes too, and says what a finish is for', () => {
    fakeApi();
    render(<CatalogPage />);
    fireEvent.input(search(), { target: { value: 'clay' } });
    expect(
      section('Finishes')
        .getAllByRole('listitem')
        .map((c) => c.dataset.finishId),
    ).toEqual(['roof.clay-tile']);
    expect(screen.queryByText(/Nothing matches/)).not.toBeInTheDocument();
    fireEvent.input(search(), { target: { value: 'window' } });
    expect(screen.queryByRole('region', { name: 'Finishes' })).not.toBeInTheDocument();
    expect(listedFinishes('PAINT.').map((f) => f.id)).toEqual(['paint.plain']);
    expect(surfacesText(finishes.get('cut.dark')!)).toBe('Drawn by the viewer only');
    expect(surfacesText(finishes.get('grass.lawn')!)).toBe('For the ground');
    expect(surfacesText(finishes.get('tile.light-60')!)).toBe(
      'For floors, walls and catalogue parts',
    );
  });

  it('is one column with the phone layout', () => {
    stubScreen('portrait');
    fakeApi();
    const { container } = render(<CatalogPage />);
    expect(container.firstElementChild).toHaveClass('catalog-page', 'mobile', 'portrait');
  });
});

it.each(['Chili', 'Pepper'])('finds %s in Pets and keeps the selected home on the link', (name) => {
  window.history.replaceState(null, '', '/catalog?home=mock-home');
  fakeApi();
  render(<CatalogPage />);
  const id = name.toLowerCase();
  fireEvent.change(search(), { target: { value: id } });
  const pet = section('Pets').getByRole('link', { name });
  expect(pet).toHaveAttribute('href', `/catalog/pets/cat.${id}?home=mock-home`);
  expect(pet.querySelector('img')).toHaveAttribute('src', `/icons/${id}.webp`);
  expect(screen.queryByText(/Nothing matches/)).toBeNull();
});

it('finds Ada in People, with no picture, and keeps the selected home on the link', () => {
  window.history.replaceState(null, '', '/catalog?home=mock-home');
  fakeApi();
  render(<CatalogPage />);
  fireEvent.change(search(), { target: { value: 'ada' } });
  const ada = section('People').getByRole('link', { name: 'Ada' });
  expect(ada).toHaveAttribute('href', '/catalog/people/ada?home=mock-home');
  expect(ada.querySelector('.catalog-thumb')).toBeEmptyDOMElement();
});
