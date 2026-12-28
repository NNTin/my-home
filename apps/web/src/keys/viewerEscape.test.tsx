import { StrictMode } from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import '../home-viewer/home-viewer';
import { buildHome } from '../builder/buildHome';
import { whileWalkSharing } from '../live-feed/sharing-ending';
import type { SceneProps } from '../scene/Scene';
import { enterEditMode, leaveEditMode } from '../test/editMode';
import { fakeApi, homeSummary } from '../test/fakeApi';
import { mockHome, testRequest } from '../test/fixtures';
import { openLevelPicker, stubScreen } from '../test/screen';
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

const escape = (target: Window | Element = window) => !fireEvent.keyDown(target, { key: 'Escape' });
const key = (k: string, init: KeyboardEventInit = {}) =>
  fireEvent.keyDown(window, { key: k, ...init });
const region = (name: string) => screen.queryByRole('region', { name });
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const levelPickerOpen = () =>
  screen.queryByRole('radiogroup', { name: 'Show up to level' }) !== null;
const scene = () => {
  if (!lastScene) throw new Error('The scene is not drawn yet');
  return lastScene;
};
const room = () => {
  const [first] = buildHome(mockHome).roomFloors;
  if (!first) throw new Error('The mock home has no room');
  return first;
};
const selectRoom = () => {
  const r = room();
  act(() => scene().pieces?.onSelectRoom?.([r.labelAt[0], r.y, r.labelAt[2]]));
};
const selectPiece = (id: string) => act(() => scene().pieces?.onSelectPiece(id));

async function open(mode: Parameters<typeof stubScreen>[0] = 'desktop') {
  const turn = stubScreen(mode);
  fakeApi({ homes: [homeSummary('mock-home', 'Mock home')], models: {} });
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

describe('Escape on a desktop', () => {
  it('is not handled when nothing is open, selected or walking', async () => {
    await open();
    expect(escape()).toBe(false);
  });

  it('closes the level picker opened over the scene clock first, each giving the focus to its trigger', async () => {
    await open();
    fireEvent.click(screen.getByRole('button', { name: /Scene clock/ }));
    openLevelPicker();
    expect(region('Scene clock')).toBeInTheDocument();
    expect(escape()).toBe(true);
    expect(levelPickerOpen()).toBe(false);
    expect(region('Scene clock')).toBeInTheDocument();
    expect(button(/^Level: /)).toHaveFocus();
    expect(escape()).toBe(true);
    expect(region('Scene clock')).toBeNull();
    expect(screen.getByRole('button', { name: /Scene clock/ })).toHaveFocus();
    expect(escape()).toBe(false);
  });

  it('closes the level picker before Add furniture, then Add, focusing Add furniture', async () => {
    await open();
    enterEditMode();
    fireEvent.click(await screen.findByRole('button', { name: 'Add furniture' }));
    expect(await screen.findByRole('region', { name: 'Add furniture' })).toBeInTheDocument();
    openLevelPicker();
    expect(escape()).toBe(true);
    expect(levelPickerOpen()).toBe(false);
    expect(region('Add furniture')).toBeInTheDocument();
    expect(escape()).toBe(true);
    expect(region('Add furniture')).toBeNull();
    expect(button('Add furniture')).toHaveFocus();
    expect(escape()).toBe(false);
  });

  it('closes a surface before it ends the measurement, then ends it', async () => {
    await open();
    fireEvent.click(button('Tools'));
    fireEvent.click(
      within(screen.getByRole('region', { name: 'Tools' })).getByRole('button', {
        name: 'Measure a distance',
      }),
    );
    key('?', { shiftKey: true });
    expect(region('Tools')).toBeInTheDocument();
    expect(region('Measure')).toBeInTheDocument();
    expect(escape()).toBe(true);
    expect(region('Tools')).toBeNull();
    expect(region('Measure')).toBeInTheDocument();
    expect(button('Tools')).toHaveFocus();
    expect(escape()).toBe(true);
    expect(region('Measure')).toBeNull();
    expect(lastScene?.measure).toBeUndefined();
    expect(escape()).toBe(false);
  });

  it('closes the inspector before it deselects, focusing the selection’s label', async () => {
    await open();
    selectRoom();
    const details = button(`${room().name}: details`);
    fireEvent.click(details);
    expect(region('Furniture')).toBeInTheDocument();
    expect(escape()).toBe(true);
    expect(region('Furniture')).toBeNull();
    expect(details).toHaveFocus();
    expect(scene().roomOutline).toBeDefined();
    expect(escape()).toBe(true);
    expect(scene().roomOutline).toBeUndefined();
    expect(escape()).toBe(false);
  });

  it('closes the Views surface before it deselects, focusing Views', async () => {
    await open();
    selectRoom();
    key('v');
    expect(region('Views')).toBeInTheDocument();
    expect(escape()).toBe(true);
    expect(region('Views')).toBeNull();
    expect(button('Views')).toHaveFocus();
    expect(scene().roomOutline).toBeDefined();
  });

  it('closes the floor overview, focusing its entry', async () => {
    await open();
    key('m');
    expect(region('Floor overview')).toBeInTheDocument();
    expect(escape()).toBe(true);
    expect(region('Floor overview')).toBeNull();
    expect(button('Floor overview')).toHaveFocus();
  });
});

describe('Escape in Walk', () => {
  it('closes the big map before it leaves Walk', async () => {
    await open();
    key('W', { shiftKey: true });
    key('m');
    expect(region('Map')).toBeInTheDocument();
    expect(escape()).toBe(true);
    expect(region('Map')).toBeNull();
    expect(lastScene?.walk).toBeDefined();
    expect(escape()).toBe(true);
    expect(lastScene?.walk).toBeUndefined();
    expect(escape()).toBe(false);
  });

  it('closes the walk options before it leaves Walk, focusing their toggle', async () => {
    await open();
    key('W', { shiftKey: true });
    expect(lastScene?.walk).toBeDefined();
    fireEvent.click(button('Walk options'));
    expect(region('Walk options')).toBeInTheDocument();
    expect(escape()).toBe(true);
    expect(region('Walk options')).toBeNull();
    expect(button('Walk options')).toHaveFocus();
    expect(lastScene?.walk).toBeDefined();
    expect(escape()).toBe(true);
    expect(lastScene?.walk).toBeUndefined();
    expect(escape()).toBe(false);
  });

  it('closes the Requests list before it leaves Walk, focusing its button', async () => {
    stubScreen('desktop');
    fakeApi({
      homes: [homeSummary('mock-home', 'Mock home')],
      models: {},
      requests: [testRequest()],
    });
    render(<App />);
    await screen.findByTestId('scene');
    key('W', { shiftKey: true });
    fireEvent.click(await screen.findByRole('button', { name: 'Requests (1)' }));
    expect(region('Photo requests')).toBeInTheDocument();
    expect(escape()).toBe(true);
    expect(region('Photo requests')).toBeNull();
    expect(button('Requests (1)')).toHaveFocus();
    expect(lastScene?.walk).toBeDefined();
    expect(escape()).toBe(true);
    expect(lastScene?.walk).toBeUndefined();
    expect(escape()).toBe(false);
  });

  it('ends the Walk share on the keypress, before the view switches to Orbit', async () => {
    await open();
    key('W', { shiftKey: true });
    const walkingWhenEnded: boolean[] = [];
    const stop = whileWalkSharing(() => walkingWhenEnded.push(lastScene?.walk !== undefined));
    try {
      fireEvent.click(button('Walk options'));
      escape();
      expect(walkingWhenEnded).toEqual([]);
      escape();
      expect(walkingWhenEnded).toEqual([true]);
      expect(lastScene?.walk).toBeUndefined();
    } finally {
      stop();
    }
  });
});

describe('Escape on a phone', () => {
  it('closes the Tools menu, then the sheet, then deselects', async () => {
    await open('portrait');
    selectPiece('souterrain-patio-door');
    const details = button(/: details$/);
    fireEvent.click(details);
    const sheet = screen.getByRole('region', { name: 'Panels' });
    expect(sheet).not.toHaveClass('sheet-collapsed');
    fireEvent.click(button('Tools'));
    expect(region('Tools')).toBeInTheDocument();
    expect(escape()).toBe(true);
    expect(region('Tools')).toBeNull();
    expect(button('Tools')).toHaveFocus();
    expect(sheet).not.toHaveClass('sheet-collapsed');
    expect(escape()).toBe(true);
    expect(sheet).toHaveClass('sheet-collapsed');
    expect(details).toHaveFocus();
    expect(escape()).toBe(true);
    expect(screen.queryByRole('button', { name: /: details$/ })).toBeNull();
    expect(escape()).toBe(false);
  });

  it('closes the floor overview, focusing its entry', async () => {
    await open('portrait');
    key('m');
    expect(region('Floor overview')).toBeInTheDocument();
    expect(escape()).toBe(true);
    expect(region('Floor overview')).toBeNull();
    expect(document.activeElement).toBe(document.querySelector('.map-entry'));
  });

  it('closes Add furniture, collapsing the sheet and focusing Add furniture', async () => {
    await open('portrait');
    enterEditMode();
    fireEvent.click(await screen.findByRole('button', { name: 'Add furniture' }));
    expect(await screen.findByRole('region', { name: 'Add furniture' })).toBeInTheDocument();
    expect(escape()).toBe(true);
    expect(region('Add furniture')).toBeNull();
    expect(screen.getByRole('region', { name: 'Panels' })).toHaveClass('sheet-collapsed');
    expect(button('Add furniture')).toHaveFocus();
  });

  it('closes the level picker before the open sheet, focusing its trigger', async () => {
    await open('portrait');
    selectPiece('souterrain-patio-door');
    fireEvent.click(button(/: details$/));
    openLevelPicker();
    expect(escape()).toBe(true);
    expect(levelPickerOpen()).toBe(false);
    expect(button(/^Level: /)).toHaveFocus();
    expect(screen.getByRole('region', { name: 'Panels' })).not.toHaveClass('sheet-collapsed');
  });
});

describe('Escape and the rest of the page', () => {
  it('is left to an editable control: typing in one closes nothing', async () => {
    await open();
    fireEvent.click(button('Tools'));
    for (const tag of ['input', 'textarea'] as const) {
      const field = document.body.appendChild(document.createElement(tag));
      try {
        expect(escape(field)).toBe(false);
        expect(region('Tools')).toBeInTheDocument();
        fireEvent.keyDown(field, { key: 'v' });
        expect(region('Views')).toBeNull();
      } finally {
        field.remove();
      }
    }
    expect(escape()).toBe(true);
    expect(region('Tools')).toBeNull();
  });

  it('is ignored once another handler took it', async () => {
    await open();
    fireEvent.click(button('Tools'));
    const taken = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    taken.preventDefault();
    act(() => void window.dispatchEvent(taken));
    expect(region('Tools')).toBeInTheDocument();
  });

  it('listens once per mounted viewer and reads the viewer as it is now after a remount', async () => {
    stubScreen('desktop');
    fakeApi({ homes: [homeSummary('mock-home', 'Mock home')], models: {} });
    const keydowns = () => {
      let n = 0;
      const add = vi.spyOn(window, 'addEventListener');
      const remove = vi.spyOn(window, 'removeEventListener');
      return {
        net: () =>
          (n =
            add.mock.calls.filter(([type]) => type === 'keydown').length -
            remove.mock.calls.filter(([type]) => type === 'keydown').length),
        restore: () => (add.mockRestore(), remove.mockRestore(), n),
      };
    };
    const count = keydowns();
    const first = render(
      <StrictMode>
        <App />
      </StrictMode>,
    );
    await screen.findByTestId('scene');
    const mounted = count.net();
    fireEvent.click(button('Tools'));
    first.unmount();
    expect(count.net()).toBe(0);
    render(
      <StrictMode>
        <App />
      </StrictMode>,
    );
    await screen.findByTestId('scene');
    expect(count.net()).toBe(mounted);
    count.restore();
    expect(region('Tools')).toBeNull();
    expect(escape()).toBe(false);
    selectRoom();
    key('v');
    expect(escape()).toBe(true);
    expect(region('Views')).toBeNull();
    expect(scene().roomOutline).toBeDefined();
  });
});
