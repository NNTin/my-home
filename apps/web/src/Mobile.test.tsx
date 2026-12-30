import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import './home-viewer/home-viewer';
import { shortLevelName } from './overlay/LevelControl';
import type { SceneProps } from './scene/Scene';
import { fakeApi, homeSummary } from './test/fakeApi';
import { testPhoto, testPlacement, testRequest } from './test/fixtures';
import { typeId } from '@my-home/shared';
import { ptzStore } from './cameras/ptz-store';
import { openLevelPicker, shownScene, stubScreen } from './test/screen';
import { loadWalkHud } from './walk/LazyWalk';

const storedQuality = () =>
  (
    JSON.parse(localStorage.getItem('my-home.graphics') ?? 'null') as {
      value?: { quality?: string };
    } | null
  )?.value?.quality ?? null;

let lastScene: SceneProps | undefined;
const shown = () => lastScene && shownScene(lastScene);
vi.mock('./catalog-page/renderThumbnail', () => ({
  renderThumbnail: () => Promise.reject(new Error('no WebGL in jsdom')),
  THUMBNAIL_SIZE: 256,
}));
vi.mock('./scene/Scene', () => ({
  Scene: (props: SceneProps) => {
    lastScene = props;
    return <div data-testid="scene" />;
  },
}));

const levelsOf = () => new Set(shown()?.walls.map((w) => w.levelId));
const viewer = () => screen.getByTestId('scene').closest('.viewer') as HTMLElement;
const sheet = () => screen.getByRole('region', { name: 'Panels' });
const topBar = () => within(screen.getByRole('toolbar'));
const level = (name: string) => openLevelPicker().getByRole('radio', { name });
const region = (name: string) => screen.queryByRole('region', { name });
const tools = () => fireEvent.click(screen.getByRole('button', { name: 'Tools' }));
const openPanel = (name: string | RegExp) => {
  tools();
  fireEvent.click(within(region('Tools')!).getByRole('button', { name }));
};
const closePanel = () => fireEvent.click(screen.getByRole('button', { name: 'Close the panel' }));

async function open(
  mode: Parameters<typeof stubScreen>[0],
  options?: Parameters<typeof fakeApi>[0],
) {
  const turn = stubScreen(mode);
  const api = fakeApi(options);
  render(<App />);
  await screen.findByTestId('scene');
  await turn.listening();
  return { turn, api };
}

beforeAll(loadWalkHud);

describe('shortLevelName', () => {
  it('shortens level names for the level switcher', () => {
    expect(shortLevelName('First floor (attic)')).toBe('Attic');
    expect(shortLevelName('Ground floor')).toBe('Ground');
    expect(shortLevelName('Souterrain')).toBe('Souterrain');
    expect(shortLevelName('floor')).toBe('Floor');
  });
});

describe('phone layout', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
    lastScene = undefined;
    window.history.replaceState(null, '', '/');
  });

  it('rests on a desktop screen: the corners, no panel', async () => {
    await open('desktop');
    expect(viewer()).not.toHaveClass('mobile');
    expect(region('Views')).not.toBeInTheDocument();
    expect(region('Furniture')).not.toBeInTheDocument();
    expect(screen.getAllByRole('toolbar').map((t) => t.getAttribute('aria-label'))).toEqual([
      'Mode and level',
      'Views, Edit and Tools',
    ]);
    expect(region('Panels')).not.toBeInTheDocument();
    expect(viewer().style.getPropertyValue('--stage-inset')).toBe('');
  });

  it('shows the 3D view with a top bar and a collapsed sheet on a phone', async () => {
    await open('portrait');
    expect(viewer()).toHaveClass('mobile', 'portrait');
    expect(region('Views')).not.toBeInTheDocument();
    expect(region('Furniture')).not.toBeInTheDocument();
    expect(sheet()).toHaveClass('sheet-collapsed');
    expect(sheet()).not.toHaveClass('sheet-side');
    expect(screen.queryByRole('tab')).not.toBeInTheDocument();
    expect(sheet().querySelector('.sheet-header')).not.toBeVisible();
    expect(topBar().getByText('Orbit')).toBeInTheDocument();
    expect(topBar().getByRole('button', { name: 'Walk and take photos' })).toBeInTheDocument();
    expect(topBar().queryByRole('button', { name: /Photos/ })).toBeNull();
    tools();
    expect(within(region('Tools')!).getByText('Mock home')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Photos (0)' })).toBeInTheDocument();
    expect(viewer().style.getPropertyValue('--stage-inset')).toBe('0px');
    expect(levelsOf()).toEqual(new Set(['souterrain']));
    expect(level('Souterrain')).toBeChecked();
  });

  it('lets a quality notice expire without updating the scene and can show it again', async () => {
    await open('portrait');
    const message = 'Showing a faster view on this device';
    vi.useFakeTimers();
    try {
      act(() => lastScene!.onNotice!(message));
      expect(screen.queryByText(message)).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Close the hints' }));
      expect(screen.getByText(message)).toBeVisible();
      const sceneWithNotice = lastScene;
      act(() => {
        vi.advanceTimersByTime(4_000);
      });
      expect(screen.queryByText(message)).toBeNull();
      expect(lastScene).toBe(sceneWithNotice);
      act(() => lastScene!.onNotice!(message));
      expect(screen.getByText(message)).toBeVisible();
    } finally {
      vi.useRealTimers();
    }
  });

  it('opens one panel at a time and closes it with one tap', async () => {
    await open('portrait');
    openPanel('Furniture controls');
    expect(sheet()).toHaveClass('sheet-half');
    expect(region('Furniture')).toBeInTheDocument();
    expect(region('Views')).not.toBeInTheDocument();
    expect(viewer().style.getPropertyValue('--stage-inset')).toBe('50%');

    openPanel('Views');
    expect(region('Views')).toBeInTheDocument();
    expect(region('Furniture')).not.toBeInTheDocument();

    closePanel();
    expect(screen.getByRole('button', { name: 'Tools' })).toHaveFocus();
    expect(sheet()).toHaveClass('sheet-collapsed');
    expect(region('Views')).not.toBeInTheDocument();

    openPanel('Views');
    expect(region('Views')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Make the panel larger' }));
    expect(sheet()).toHaveClass('sheet-full');
    expect(viewer().style.getPropertyValue('--sheet-size')).toBe('100%');
    expect(viewer().style.getPropertyValue('--stage-inset')).toBe('50%');
  });

  it('switches the cutaway level in the top bar', async () => {
    await open('portrait');
    expect(screen.queryByRole('radiogroup', { name: 'Show up to level' })).toBeNull();
    expect(level('Souterrain')).toBeChecked();
    expect(level('Roof')).not.toBeChecked();
    expect(level('First floor (attic)')).toHaveTextContent('Attic');

    fireEvent.click(level('Roof'));
    expect(levelsOf()).toEqual(new Set(['souterrain', 'ground-floor', 'first-floor']));

    fireEvent.click(level('Souterrain'));
    expect(level('Souterrain')).toBeChecked();
    expect(level('Roof')).not.toBeChecked();
    expect(levelsOf()).toEqual(new Set(['souterrain']));

    fireEvent.keyDown(level('Souterrain'), { key: 'ArrowLeft' });
    expect(level('Ground floor')).toBeChecked();
    expect(level('Ground floor')).toHaveFocus();
    expect(levelsOf()).toEqual(new Set(['souterrain', 'ground-floor']));
    fireEvent.keyDown(level('Ground floor'), { key: 'ArrowRight' });
    fireEvent.keyDown(level('Souterrain'), { key: 'ArrowRight' });
    expect(level('Roof')).toBeChecked();

    fireEvent.click(level('Souterrain'));
    fireEvent.click(screen.getByRole('switch', { name: 'Edit' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add furniture' }));
    expect(await screen.findByText('Add to Souterrain')).toBeInTheDocument();
  });

  it('opens Tools at once after a piece is placed from the picker, and keeps it open', async () => {
    await open('portrait');
    fireEvent.click(screen.getByRole('switch', { name: 'Edit' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add furniture' }));
    fireEvent.click(await screen.findByRole('button', { name: /Wall cabinet/ }));
    tools();
    expect(region('Tools')).toBeInTheDocument();
    for (let turn = 0; turn < 20; turn += 1) await act(async () => {});
    expect(region('Tools')).toBeInTheDocument();
  });

  it('shows opening details in a shallow sheet and gives focus back on close', async () => {
    await open('portrait');
    act(() => lastScene!.pieces!.onSelectPiece('souterrain-patio-door'));
    const details = screen.getByRole('button', { name: /: details$/ });
    fireEvent.click(details);
    expect(within(sheet()).getByRole('heading', { level: 2 })).toBeVisible();
    expect(within(region('Furniture')!).queryByRole('heading')).toBeNull();
    expect(viewer().style.getPropertyValue('--stage-inset')).toBe('28%');
    closePanel();
    expect(details).toHaveFocus();
    expect(sheet()).toHaveClass('sheet-collapsed');
    fireEvent.click(details);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(details).toHaveFocus();
    expect(sheet()).toHaveClass('sheet-collapsed');
  });

  it('offers the quality setting in the Views panel, in the same words as a desktop, and remembers it', async () => {
    await open('portrait');
    expect(lastScene?.quality).toBe('auto');
    openPanel('Views');
    const views = region('Views') ?? document.body;
    fireEvent.click(within(views).getByRole('tab', { name: 'Rendering' }));
    const quality = within(await within(views).findByRole('group', { name: 'Quality' }));
    expect(quality.getAllByRole('radio').map((r) => r.getAttribute('aria-label'))).toEqual([
      'Fast',
      'Auto',
      'Beautiful',
    ]);
    expect(quality.getByLabelText('Auto')).toBeChecked();
    fireEvent.click(quality.getByLabelText('Beautiful'));
    expect(lastScene?.quality).toBe('beautiful');
    expect(storedQuality()).toBe('beautiful');
  });

  it('folds the rarely used switches away and shows or hides a whole group', async () => {
    await open('portrait');
    openPanel('Views');
    const panel = within(region('Views')!);
    expect(panel.getByRole('switch', { name: 'Room names' })).not.toBeChecked();
    expect(panel.getByRole('switch', { name: 'Compass letters' })).not.toBeChecked();
    fireEvent.click(panel.getByRole('switch', { name: 'Room names' }));
    expect(lastScene?.labels.length).toBeGreaterThan(0);
    expect(lastScene?.lettersHidden).toBe(true);
    fireEvent.click(panel.getByRole('switch', { name: 'Compass letters' }));
    expect(lastScene?.lettersHidden).toBe(false);
    expect(panel.getByRole('switch', { name: 'Ceiling lights' })).not.toBeChecked();
    expect(lastScene?.looks?.ceilingLights).toBe(false);
    fireEvent.click(panel.getByRole('switch', { name: 'Ceiling lights' }));
    expect(lastScene?.looks?.ceilingLights).toBe(true);
    const outdoor = panel.getByRole('group', { name: 'Outdoor' });
    expect(outdoor).not.toHaveAttribute('open');
    expect(outdoor).toHaveTextContent('4 of 4 shown');
    expect(panel.getByRole('group', { name: 'Apartments' })).not.toHaveAttribute('open');
    expect(panel.getByRole('group', { name: 'Hide a level' })).not.toHaveAttribute('open');

    fireEvent.click(within(outdoor).getByRole('button', { name: 'Hide all' }));
    expect(shown()?.outdoorAreas).toEqual([]);
    expect(shown()?.terrain).toEqual([]);
    expect(outdoor).toHaveTextContent('0 of 4 shown');
    expect(within(outdoor).getByRole('button', { name: 'Hide all' })).toBeDisabled();

    fireEvent.click(within(outdoor).getByRole('checkbox', { name: 'Driveway' }));
    expect(shown()?.outdoorAreas.map((a) => a.id)).toEqual(['driveway']);
    fireEvent.click(within(outdoor).getByRole('button', { name: 'Show all' }));
    expect(shown()?.outdoorAreas).toHaveLength(3);
    expect(shown()?.terrain).not.toEqual([]);

    const apartments = panel.getByRole('group', { name: 'Apartments' });
    fireEvent.click(within(apartments).getByRole('checkbox', { name: 'Ground-floor apartment' }));
    expect(levelsOf().has('ground-floor')).toBe(false);
  });

  it('opens the catalogue from Tools, keeping the home', async () => {
    window.history.replaceState(null, '', '/?home=mock-home&sheet=half');
    await open('portrait');
    tools();
    const catalogue = screen.getByRole('link', { name: 'Catalogue' });
    expect(catalogue).toHaveAttribute('href', '/catalog?home=mock-home');
    await import('./catalog-page/CatalogPage');
    fireEvent.click(catalogue);
    expect(await screen.findByRole('heading', { name: 'Catalogue' })).toBeInTheDocument();
    expect(screen.queryByRole('toolbar')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Catalogue' }).closest('.catalog-page')).toHaveClass(
      'mobile',
      'portrait',
    );
  });

  it('opens photos and requests from Tools', async () => {
    const photo = testPhoto({ id: 'hallway' });
    await open('portrait', { photos: [photo], requests: [testRequest()] });
    const photos = async () => {
      tools();
      return screen.findByRole('button', { name: 'Photos (1), 1 requested' });
    };
    let button = await photos();
    expect(button).toHaveAttribute('aria-pressed', 'false');
    expect(
      within(region('Tools')!).getByRole('button', { name: 'Requests (1)' }),
    ).toBeInTheDocument();
    expect(lastScene?.photoMarkers).toEqual([]);

    fireEvent.click(button);
    expect(region('Tools')).not.toBeInTheDocument();
    expect(sheet()).toHaveClass('sheet-half');
    expect(within(sheet()).getByRole('heading', { name: 'Photos' })).toBeVisible();
    expect(region('Photos')).toBeInTheDocument();
    expect(lastScene?.photoMarkers?.map((m) => m.id)).toEqual(['hallway']);

    openPanel('Requests (1)');
    expect(within(sheet()).getByRole('heading', { name: 'Requests' })).toBeVisible();
    expect(within(region('Photos')!).getByText(testRequest().reason)).toBeInTheDocument();

    openPanel(/^Photos/);
    button = await photos();
    expect(button).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(button);
    expect(sheet()).toHaveClass('sheet-collapsed');
    openPanel('Furniture controls');
    expect(lastScene?.photoMarkers).toEqual([]);
  });

  it('reaches the trash from the photos, without a second row of tabs', async () => {
    await open('portrait', { photos: [testPhoto({ id: 'hallway' })] });
    tools();
    fireEvent.click(await screen.findByRole('button', { name: 'Photos (1)' }));
    expect(screen.queryByRole('tab')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Close' })).not.toBeInTheDocument();

    fireEvent.click(await screen.findByRole('button', { name: /Trash \(0\)/ }));
    expect(screen.getByText('The trash is empty.')).toBeInTheDocument();
    expect(within(sheet()).getByRole('heading', { name: 'Photos' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: /Back to the photos/ }));
    expect(screen.queryByText('The trash is empty.')).not.toBeInTheDocument();
  });

  it('opens the sheet on the photo of a camera marker that is tapped', async () => {
    await open('portrait', { photos: [testPhoto({ id: 'hallway' })] });
    tools();
    fireEvent.click(await screen.findByRole('button', { name: 'Photos (1)' }));
    closePanel();
    expect(sheet()).toHaveClass('sheet-collapsed');

    lastScene?.onSelectPhoto?.('hallway');
    expect(await screen.findByRole('group', { name: 'Photo details' })).toBeInTheDocument();
    expect(sheet()).toHaveClass('sheet-half');
  });

  it('leaves the whole screen to walking and comes back as it was', async () => {
    await open('portrait');
    fireEvent.click(level('Ground floor'));
    openPanel('Furniture controls');
    fireEvent.click(topBar().getByRole('button', { name: 'Walk and take photos' }));

    expect(viewer()).toHaveClass('mobile', 'walking');
    expect(screen.getByRole('application', { name: 'Movement pad' })).toBeInTheDocument();
    expect(screen.queryByRole('toolbar')).not.toBeInTheDocument();
    expect(region('Panels')).not.toBeInTheDocument();
    expect(viewer().style.getPropertyValue('--stage-inset')).toBe('');

    fireEvent.click(screen.getByRole('button', { name: /Exit/ }));
    expect(level('Ground floor')).toBeChecked();
    expect(sheet()).toHaveClass('sheet-half');
    expect(region('Furniture')).toBeInTheDocument();
  });

  it('follows the screen: desktop, phone upright, phone across', async () => {
    const { turn } = await open('desktop');
    fireEvent.click(openLevelPicker().getByLabelText('Souterrain'));

    turn('portrait');
    expect(viewer()).toHaveClass('mobile', 'portrait');
    expect(region('Views')).not.toBeInTheDocument();
    expect(level('Souterrain')).toBeChecked();
    openPanel('Furniture controls');
    expect(viewer().style.getPropertyValue('--stage-inset')).toBe('50%');

    turn('landscape');
    expect(viewer()).toHaveClass('mobile', 'landscape');
    expect(sheet()).toHaveClass('sheet-side', 'sheet-half');
    expect(viewer().style.getPropertyValue('--stage-inset')).toBe('45%');
    expect(region('Furniture')).toBeInTheDocument();

    turn('desktop');
    expect(screen.getByRole('toolbar', { name: 'Views, Edit and Tools' })).toBeInTheDocument();
    expect(region('Furniture')).not.toBeInTheDocument();
    expect(region('Panels')).not.toBeInTheDocument();
    expect(levelsOf()).toEqual(new Set(['souterrain']));
  });

  it('opens the PTZ panel of a selected camera in the sheet, upright and across, and looks through it', async () => {
    const camera = testPlacement({
      id: 'souterrain-emeet-pixy-1',
      typeId: typeId('electric.emeet-pixy'),
      name: 'Work room · left camera',
    });
    const { turn } = await open('portrait', { placements: [camera] });
    await vi.waitFor(() => expect(lastScene?.furniture.some((f) => f.id === camera.id)).toBe(true));
    act(() => lastScene?.handlers.onSelect(camera.id));
    const ptz = () => within(within(sheet()).getByRole('group', { name: 'Pan, tilt and zoom' }));
    fireEvent.click(ptz().getByRole('button', { name: 'Tilt up' }));
    expect(ptz().getByText('5° up')).toBeInTheDocument();
    turn('landscape');
    expect(sheet()).toHaveClass('sheet-side');
    fireEvent.click(ptz().getByRole('button', { name: 'Pan left' }));
    expect(ptz().getByText('5° left')).toBeInTheDocument();
    fireEvent.click(ptz().getByRole('button', { name: 'Look through' }));
    expect(sheet()).toHaveClass('sheet-collapsed');
    const look = within(screen.getByRole('region', { name: "The camera's view" }));
    fireEvent.click(look.getByRole('button', { name: 'Tilt down' }));
    expect(lastScene?.viewpoint?.pose.pitch).toBeCloseTo(0, 9);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('region', { name: "The camera's view" })).toBeNull();
    expect(lastScene?.viewpoint).toBeUndefined();
    ptzStore.clear();
  });

  it('opens with a panel from the address: ?panel=furniture&sheet=full', async () => {
    window.history.replaceState(null, '', '/?panel=furniture&sheet=full');
    await open('portrait');
    expect(sheet()).toHaveClass('sheet-full');
    expect(within(sheet()).getByRole('heading', { name: 'Furniture', level: 2 })).toBeVisible();
    expect(region('Furniture')).toBeInTheDocument();
  });

  it('opens the requests from the address, on a phone and on a desktop', async () => {
    window.history.replaceState(null, '', '/?panel=requests');
    const { turn } = await open('landscape', { requests: [testRequest()] });
    expect(sheet()).toHaveClass('sheet-half');
    expect(within(sheet()).getByRole('heading', { name: 'Requests' })).toBeVisible();
    expect(await screen.findByText(testRequest().reason)).toBeInTheDocument();

    turn('desktop');
    expect(region('Photos')).toBeInTheDocument();
    expect(screen.getByText(testRequest().reason)).toBeInTheDocument();
  });

  it('closes the Tools menu with Escape and gives the focus back to Tools', async () => {
    await open('portrait');
    tools();
    expect(region('Tools')).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(region('Tools')).not.toBeInTheDocument();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Tools' }));
  });

  it('offers the home selector in Tools when there are several homes', async () => {
    await open('portrait', {
      homes: [homeSummary('mock-home', 'Mock home'), homeSummary('other', 'Other home')],
    });
    tools();
    expect(within(region('Tools')!).getByLabelText('Home')).toHaveValue('mock-home');
  });
});
