import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { actorStore } from '../actors/store';
import { ActorOutlet, ActorOverlay } from './ActorSlots';

vi.mock('../models/model-layer', () => ({
  ActorModels: () => null,
  ActorRoster: () => <button type="button">Pet Chili</button>,
}));
vi.mock('../quality/perfSwitch', () => ({ usePerfShown: () => false }));

const chili = { id: 'chili', name: 'Chili', model: 'cat.chili', x: 0, z: 0, yaw: 0 };

afterEach(() => act(() => actorStore.setActors([])));

describe('where the pet controls stand in the page', () => {
  it('puts them in the outlet after the other controls, so Tab reaches them last', async () => {
    vi.spyOn(actorStore, 'shown').mockReturnValue([chili] as never);
    render(
      <div className="stage">
        <ActorOverlay />
        <button type="button">Tools</button>
        <ActorOutlet />
      </div>,
    );
    const pet = await screen.findByRole('button', { name: 'Pet Chili' });
    expect(pet.parentElement?.className).toBe('actor-outlet');
    const buttons = screen.getAllByRole('button').map((b) => b.textContent);
    expect(buttons).toEqual(['Tools', 'Pet Chili']);
  });

  it('stays where the scene is when the page has no outlet', async () => {
    vi.spyOn(actorStore, 'shown').mockReturnValue([chili] as never);
    const { container } = render(
      <div className="scene">
        <ActorOverlay />
      </div>,
    );
    const pet = await screen.findByRole('button', { name: 'Pet Chili' });
    expect(pet.parentElement).toBe(container.firstElementChild);
  });
});
