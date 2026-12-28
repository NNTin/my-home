import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import '../home-viewer/home-viewer';
import type { SceneProps } from '../scene/Scene';
import { fakeApi, homeSummary } from '../test/fakeApi';
import { stubScreen } from '../test/screen';

let lastScene: SceneProps | undefined;
vi.mock('../scene/Scene', () => ({
  Scene: (props: SceneProps) => {
    lastScene = props;
    return <div data-testid="scene" />;
  },
}));
vi.mock('../piece-page/Inspector', () => ({ Inspector: () => <div data-testid="inspector" /> }));
vi.mock('../catalog-page/renderThumbnail', () => ({
  renderThumbnail: () => Promise.reject(new Error('no WebGL in jsdom')),
  THUMBNAIL_SIZE: 256,
}));

const escape = () => !fireEvent.keyDown(window, { key: 'Escape' });
const key = (k: string, init: KeyboardEventInit = {}) =>
  fireEvent.keyDown(window, { key: k, ...init });

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Escape while the walk HUD is still loading', () => {
  it('closes the floor overview, focusing its entry, and leaves Walk', async () => {
    const turn = stubScreen('desktop');
    fakeApi({ homes: [homeSummary('mock-home', 'Mock home')], models: {} });
    render(<App />);
    await screen.findByTestId('scene');
    await turn.listening();

    key('m');
    expect(screen.queryByRole('region', { name: 'Floor overview' })).toBeNull();
    expect(escape()).toBe(true);
    expect(screen.getByRole('button', { name: 'Floor overview' })).toHaveFocus();

    key('W', { shiftKey: true });
    expect(lastScene?.walk).toBeDefined();
    expect(screen.queryByRole('application', { name: 'Movement pad' })).toBeNull();
    expect(escape()).toBe(true);
    expect(lastScene?.walk).toBeUndefined();
  });
});
