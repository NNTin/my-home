import { render } from '@testing-library/react';
import { act } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { actorStore } from '../actors/store';
import type { Actor } from '../actors/actor';
import { MapMoving } from './MapMarks';

const chili: Actor = {
  id: 'chili',
  name: 'Chili',
  model: 'cat.chili',
  rest: { levelId: 'souterrain', x: 2.4, z: -2.6, yaw: 0, state: 'sit' },
};

afterEach(() =>
  act(() => {
    actorStore.setActors([]);
    actorStore.see(new Map());
  }),
);

const map = (level: string) =>
  render(
    <svg>
      <MapMoving level={{ levelId: level, swings: [] }} ground="ground" metre={0.1} turn={30} />
    </svg>,
  ).container;

describe('pets on the map', () => {
  it('draws a paw where the pet is, upright whatever the map is turned to', () => {
    act(() => actorStore.setActors([chili]));
    const pet = map('souterrain').querySelector('.map-pet');
    expect(pet?.getAttribute('data-actor')).toBe('chili');
    expect(pet?.getAttribute('data-state')).toBe('sit');
    expect(pet?.getAttribute('transform')).toBe(
      'translate(2.400 -2.600) rotate(-30.00) scale(0.1)',
    );
    expect(pet?.querySelector('title')?.textContent).toBe('Chili');
    expect(pet?.querySelectorAll('circle')).toHaveLength(4);
    expect(pet?.querySelector('.map-heading, .map-live')).toBeNull();
  });

  it('draws it on its own level only, and follows it', () => {
    act(() => actorStore.setActors([chili]));
    expect(map('ground').querySelector('.map-pet')).toBeNull();
    const shown = map('souterrain');
    act(() =>
      actorStore.show([
        { id: 'chili', levelId: 'souterrain', x: 2.4, z: -2, yaw: 0, state: 'walk', moving: true },
      ]),
    );
    const pet = shown.querySelector('.map-pet');
    expect(pet?.getAttribute('data-state')).toBe('walk');
    expect(Number(pet?.getAttribute('data-z'))).toBeGreaterThan(-2.6);
  });

  it('names a cat the home sees, with its age at its last known place', () => {
    act(() => actorStore.setActors([chili]));
    const shown = map('souterrain');
    expect(shown.querySelector('[data-age]')).toBeNull();
    const seen = {
      x: 2.4,
      y: 0,
      z: -2.6,
      levelId: 'souterrain',
      updatedAt: new Date().toISOString(),
    };
    act(() => actorStore.see(new Map([['chili', { ...seen, resting: false }]])));
    expect(shown.querySelector('[data-age]')?.textContent).toBe('Chili');
    act(() => actorStore.see(new Map([['chili', { ...seen, resting: true }]])));
    expect(shown.querySelector('[data-age]')?.textContent).toBe('Chili, just now');
  });
});
