import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it } from 'vitest';
import { KnownCats } from './KnownCats';
import { knownCats, learnCat } from './locate/objects/known-cats';

const look = { model: 'dinov2-small-int8', values: [1, 0], coverage: 0.5, confidence: 1 };

beforeEach(() => localStorage.clear());

it('lists the cats this phone knows and forgets the one that is asked for', () => {
  learnCat({ homeId: 'home-a', actorId: 'chili', name: 'Chili' }, [look, look]);
  learnCat({ homeId: 'home-a', actorId: null, name: 'another cat' }, [look]);
  render(<KnownCats busy={false} />);
  expect(screen.getAllByTestId('known-cat').map((line) => line.textContent)).toEqual([
    'This phone knows Chili by 2 looks (numbers, no pictures). Forget Chili',
    'This phone knows another cat by 1 look (numbers, no pictures). Forget another cat',
  ]);
  fireEvent.click(screen.getByRole('button', { name: 'Forget Chili' }));
  expect(screen.getAllByTestId('known-cat')).toHaveLength(1);
  expect(knownCats().map(({ actorId }) => actorId)).toEqual([null]);
});

it('forgets nobody while a session runs', () => {
  learnCat({ homeId: 'home-a', actorId: 'chili', name: 'Chili' }, [look]);
  render(<KnownCats busy />);
  expect(screen.getByRole('button', { name: 'Forget Chili' })).toBeDisabled();
});
