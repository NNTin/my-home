import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import '../home-viewer/home-viewer';
import { buildHome } from '../builder/buildHome';
import type { SceneProps } from '../scene/Scene';
import { enterEditMode, leaveEditMode } from '../test/editMode';
import { fakeApi, homeSummary } from '../test/fakeApi';
import { mockHome, testPhoto, testRequest } from '../test/fixtures';
import { stubScreen } from '../test/screen';
import { loadWalkHud } from '../walk/LazyWalk';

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
const region = (name: string) => screen.queryByRole('region', { name });
const group = (name: string) => screen.queryByRole('group', { name });
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const walk = () => key('W', { shiftKey: true });

function selectRoom() {
  const [room] = buildHome(mockHome).roomFloors;
  if (!room || !lastScene) throw new Error('nothing to select');
  act(() => lastScene?.pieces?.onSelectRoom?.([room.labelAt[0], room.y, room.labelAt[2]]));
  press(`${room.name}: details`);
}

async function openPhotos() {
  press('Tools');
  press(/^Photos \(/);
  await screen.findByRole('region', { name: 'Photos' });
}

interface Surface {
  name: string;
  close: string;
  open(): void | Promise<void>;
  shown(): HTMLElement | null;
}

const SURFACES: Surface[] = [
  {
    name: 'Views',
    close: 'Close Views',
    open: () => key('v'),
    shown: () => region('Views'),
  },
  { name: 'Tools', close: 'Close Tools', open: () => press('Tools'), shown: () => region('Tools') },
  { name: 'Photos', close: 'Close Photos', open: openPhotos, shown: () => region('Photos') },
  {
    name: 'a photo’s details',
    close: 'Close photo details',
    open: async () => {
      await openPhotos();
      const thumbnail = await vi.waitFor(() => {
        const found = document.querySelector('.thumbnail');
        if (!found) throw new Error('no photo yet');
        return found;
      });
      fireEvent.click(thumbnail);
    },
    shown: () => group('Photo details'),
  },
  {
    name: 'Add furniture',
    close: 'Close Add furniture',
    open: async () => {
      enterEditMode();
      fireEvent.click(await screen.findByRole('button', { name: 'Add furniture' }));
      await screen.findByRole('region', { name: 'Add furniture' });
    },
    shown: () => region('Add furniture'),
  },
  {
    name: 'the floor overview',
    close: 'Close the map',
    open: () => key('m'),
    shown: () => region('Floor overview'),
  },
  {
    name: 'the inspector',
    close: 'Close inspector',
    open: selectRoom,
    shown: () => region('Furniture'),
  },
  {
    name: 'the walk map',
    close: 'Close the map',
    open: () => (walk(), key('m')),
    shown: () => region('Map'),
  },
  {
    name: 'the walk options',
    close: 'Close walk options',
    open: () => (walk(), press('Walk options')),
    shown: () => region('Walk options'),
  },
  {
    name: 'the walk’s photo requests',
    close: 'Close photo requests',
    open: async () => {
      walk();
      fireEvent.click(await screen.findByRole('button', { name: 'Requests (1)' }));
    },
    shown: () => region('Photo requests'),
  },
];

async function start() {
  const turn = stubScreen('desktop');
  fakeApi({
    homes: [homeSummary('mock-home', 'Mock home')],
    models: {},
    photos: [testPhoto()],
    requests: [testRequest()],
  });
  render(<App />);
  await screen.findByTestId('scene');
  await turn.listening();
}

afterEach(() => {
  leaveEditMode();
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
  lastScene = undefined;
  window.history.replaceState(null, '', '/');
});

beforeAll(loadWalkHud);

describe('every surface that opens', () => {
  it.each(SURFACES)('$name has one ✕ named "$close" that closes it', async (surface) => {
    await start();
    await surface.open();
    const shown = surface.shown();
    if (!shown) throw new Error(`${surface.name} did not open`);
    const closes = within(shown).getAllByRole('button', { name: /^Close / });
    expect(closes.map((button) => button.getAttribute('label'))).toContain(surface.close);
    expect(
      within(shown).queryByRole('button', { name: /^(Close|Done|Got it|Dismiss)$/ }),
    ).toBeNull();
    fireEvent.click(within(shown).getByRole('button', { name: surface.close }));
    expect(surface.shown()).toBeNull();
  });

  it.each(SURFACES)('$name closes with one Escape, and nothing else does', async (surface) => {
    await start();
    await surface.open();
    expect(surface.shown()).not.toBeNull();
    const walking = lastScene?.walk !== undefined;
    expect(escape()).toBe(true);
    expect(surface.shown()).toBeNull();
    expect(lastScene?.walk !== undefined).toBe(walking);
    if (surface.close === 'Close photo details') {
      expect(region('Photos')).not.toBeNull();
      expect(document.activeElement).toBe(document.querySelector('.thumbnail'));
    }
  });

  it('closes a picker opened after a layer first, then the layer', async () => {
    await start();
    await SURFACES.find(({ close }) => close === 'Close photo details')?.open();
    const trigger = document.querySelector<HTMLElement>('.hud-level-trigger');
    if (!trigger) throw new Error('no level picker');
    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(escape()).toBe(true);
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(group('Photo details')).not.toBeNull();
    expect(escape()).toBe(true);
    expect(group('Photo details')).toBeNull();
    expect(region('Photos')).not.toBeNull();
  });
});
