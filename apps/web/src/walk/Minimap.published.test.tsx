import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { buildHome } from '../builder/buildHome';
import { furniture } from '../catalog/furniture';
import { createContext } from '../editor/operations';
import { publishedStates } from '../published/states';
import { mockHome } from '../test/fixtures';
import type { Figure } from './figure';
import { Minimap } from './Minimap';
import { minimapLevels } from './minimap';

const levels = minimapLevels(
  buildHome(mockHome),
  createContext(mockHome, furniture).plans,
  'souterrain',
);
const start: Figure = { x: 0.5, z: 0, y: -1.2, levelId: 'souterrain', yaw: 0, pitch: 0 };

const map = (overview?: { levelId: string; onClose(): void }) => (
  <Minimap
    figure={overview ? undefined : start}
    overview={overview}
    levels={levels}
    groundLevelId="souterrain"
    northBearing={30}
    roomId="souterrain-hallway"
    requests={[]}
    photos={[]}
  />
);

afterEach(() => localStorage.clear());

describe('the map publishes', () => {
  it('closed, open once enlarged, closed again, and nothing once it is gone', () => {
    const { unmount } = render(map());
    expect(publishedStates().map).toBe('closed');
    fireEvent.click(screen.getByRole('button', { name: /Tap to enlarge/ }));
    expect(publishedStates().map).toBe('open');
    fireEvent.click(screen.getByRole('button', { name: 'Close the map' }));
    expect(publishedStates().map).toBe('closed');
    unmount();
    expect(publishedStates().map).toBeUndefined();
  });

  it('open for the overview map', () => {
    const { unmount } = render(map({ levelId: 'souterrain', onClose: () => {} }));
    expect(publishedStates().map).toBe('open');
    unmount();
  });
});
