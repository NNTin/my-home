import { descriptionOf } from '@my-home/shared/catalog-descriptions';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { furniture } from '../catalog/furniture';
import { stubScreen } from '../test/screen';
import type { LayoutMode } from '../hud/useLayoutMode';
import { AddFurniturePanel, matchingCategories } from './AddFurniturePanel';

const arrivals = vi.hoisted(() => [] as (boolean | undefined)[]);

vi.mock('../hud/SkPanel', async (original) => {
  const real = await original<typeof import('../hud/SkPanel')>();
  return {
    SkPanel: (props: Parameters<typeof real.SkPanel>[0]) => {
      arrivals.push(props.arrive);
      return real.SkPanel(props);
    },
  };
});

function open(mode: LayoutMode) {
  stubScreen(mode);
  arrivals.length = 0;
  const onPlace = vi.fn();
  render(
    <AddFurniturePanel
      loading={false}
      error={undefined}
      levelName="Souterrain"
      rooms={[]}
      roomId={undefined}
      onRoomChange={vi.fn()}
      categories={furniture.categories}
      onPlace={onPlace}
      onClose={vi.fn()}
    />,
  );
  return onPlace;
}

describe('the Add furniture picker', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('describes each piece once the descriptions are in', async () => {
    open('desktop');
    const bed = document.querySelector('sakuga-card[label="Bed"]');
    await waitFor(() =>
      expect(bed?.getAttribute('description')).toBe(descriptionOf('furniture.bed')),
    );
  });

  it('opens in place in a phone sheet, so a tap on a card is not moved onto its neighbour', () => {
    const onPlace = open('portrait');
    expect(arrivals.length).toBeGreaterThan(0);
    expect(arrivals.every((arrive) => arrive === false)).toBe(true);
    screen.getByRole('button', { name: /Wall cabinet/ }).click();
    expect(onPlace).toHaveBeenCalledWith('kitchen.wall-cabinet');
  });

  it('still lands as a floating panel on a desktop', () => {
    open('desktop');
    expect(arrivals.every((arrive) => arrive === true)).toBe(true);
  });
});

describe('a type in the Add list', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('is shown by its catalogue thumbnail, never by an emoji', async () => {
    open('desktop');
    const card = screen.getByRole('button', { name: /Wall cabinet/ });
    await vi.waitFor(() => expect(card.querySelector('.type-thumb')).not.toBeNull());
    expect(card).not.toHaveTextContent(/\p{Extended_Pictographic}/u);
    for (const each of screen.getAllByRole('button'))
      expect(each).not.toHaveTextContent(/\p{Extended_Pictographic}/u);
  });
});

describe('the search of the Add list', () => {
  afterEach(() => vi.unstubAllGlobals());

  const search = () => screen.getByRole('searchbox', { name: 'Search furniture' });
  const cards = () =>
    [...document.querySelectorAll('sakuga-card')].map((c) => c.getAttribute('label'));

  it('shows only the types that match "plant", by name, category or id', () => {
    open('desktop');
    const all = cards();
    fireEvent.input(search(), { target: { value: 'plant' } });
    const shown = cards();
    expect(shown.length).toBeGreaterThan(0);
    expect(shown.length).toBeLessThan(all.length);
    const expected = matchingCategories(furniture.categories, 'plant').flatMap((c) =>
      c.types.map((t) => t.name),
    );
    expect(shown).toEqual(expected);
    for (const c of furniture.categories)
      for (const t of c.types)
        if (shown.includes(t.name))
          expect([c.name, t.name, t.id, t.type.id].some((text) => /plant/i.test(text))).toBe(true);
    expect(screen.queryByRole('button', { name: /Wall cabinet/ })).toBeNull();
  });

  it('says so when nothing matches, and shows every type again once cleared', () => {
    open('desktop');
    const all = cards();
    fireEvent.input(search(), { target: { value: 'zzz-nothing' } });
    expect(cards()).toEqual([]);
    expect(screen.getByRole('status')).toHaveTextContent('Nothing matches “zzz-nothing”.');
    fireEvent.input(search(), { target: { value: '' } });
    expect(cards()).toEqual(all);
  });
});
