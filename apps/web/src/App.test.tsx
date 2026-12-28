import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import './home-viewer/home-viewer';
import { enterEditMode } from './test/editMode';
import type { SceneProps } from './scene/Scene';
import { fakeApi, homeSummary } from './test/fakeApi';
import { mockHome } from './test/fixtures';
import { openLevelPicker, shownScene, stubScreen } from './test/screen';
import { WALK_SESSION_KEY, WALK_SESSION_VERSION } from './walk/walkSession';
import { loadWalkHud } from './walk/LazyWalk';

const storedQuality = () =>
  (
    JSON.parse(localStorage.getItem('my-home.graphics') ?? 'null') as {
      value?: { quality?: string };
    } | null
  )?.value?.quality ?? null;

let lastScene: SceneProps | undefined;
const shown = () => lastScene && shownScene(lastScene);
const views = async () => fireEvent.click(await screen.findByRole('button', { name: 'Views' }));
const tools = async () => fireEvent.click(await screen.findByRole('button', { name: 'Tools' }));
vi.mock('./scene/Scene', () => ({
  Scene: (props: SceneProps) => {
    lastScene = props;
    return <div data-testid="scene" />;
  },
}));

vi.mock('./piece-page/Inspector', () => ({ Inspector: () => <div data-testid="inspector" /> }));
vi.mock('./catalog-page/renderThumbnail', () => ({
  renderThumbnail: () => Promise.reject(new Error('no WebGL in jsdom')),
  THUMBNAIL_SIZE: 256,
}));

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

function stubApi(
  homes = [homeSummary('mock-home', 'Mock home')],
  models: Record<string, unknown> = {},
) {
  return fakeApi({ homes, models }).fetch;
}

const levelsOf = () => new Set(shown()?.walls.map((w) => w.levelId));

beforeAll(loadWalkHud);

describe('App', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
    sessionStorage.clear();
    lastScene = undefined;
    window.history.replaceState(null, '', '/');
  });

  it('a desktop draws beautiful by default; ?quality= and the Quality control change it', async () => {
    stubApi();
    const first = render(<App />);
    await screen.findByTestId('scene');
    expect(lastScene?.quality).toBe('beautiful');
    first.unmount();

    window.history.replaceState(null, '', '/?quality=fast');
    render(<App />);
    await screen.findByTestId('scene');
    expect(lastScene?.quality).toBe('fast');
    expect(storedQuality()).toBeNull();
    await views();
    fireEvent.click(screen.getByRole('tab', { name: 'Rendering' }));
    const quality = within(await screen.findByRole('group', { name: 'Quality' }));
    expect(quality.getByLabelText('Fast')).toBeChecked();
    fireEvent.click(quality.getByLabelText('Auto'));
    expect(lastScene?.quality).toBe('auto');
    expect(storedQuality()).toBe('auto');
  });

  it('loads the first home from the API and starts in the souterrain, upper levels unchecked', async () => {
    const fetchMock = stubApi();
    render(<App />);

    expect(await screen.findByTestId('scene')).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith('/api/bootstrap', expect.anything());
    const asked = fetchMock.mock.calls.map(([url]) => String(url));
    expect(asked).not.toContain('/api/homes');
    expect(asked).not.toContain('/api/homes/mock-home');
    expect(asked.filter((url) => /\/(placements|opening-overrides)/.test(url))).toEqual([]);
    await tools();
    expect(screen.getByText('Mock home')).toBeInTheDocument();
    expect(levelsOf()).toEqual(new Set(['souterrain']));
    expect(shown()?.roofPlanes).toEqual([]);
    const cutaway = openLevelPicker();
    expect(cutaway.getByLabelText('Souterrain')).toBeChecked();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('radiogroup', { name: 'Show up to level' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Level: Souterrain' })).toHaveFocus();
    await views();
    const levels = within(screen.getByRole('group', { name: 'Hide a level' }));
    expect(levels.getByRole('checkbox', { name: 'Souterrain' })).toBeChecked();
    expect(levels.getByRole('checkbox', { name: 'Ground floor' })).not.toBeChecked();
    expect(levels.getByRole('checkbox', { name: 'First floor (attic)' })).not.toBeChecked();
    expect(lastScene?.northBearing).toBe(0);
    expect(lastScene?.markers.map((m) => m.label)).toEqual(['N', 'E', 'S', 'W']);
    expect(shown()?.outdoorAreas.map((a) => a.name)).toEqual([
      'Souterrain garden',
      'Ground-floor garden',
      'Driveway',
    ]);
  });

  it('cuts away the upper levels to look into the souterrain', async () => {
    stubApi();
    render(<App />);
    await screen.findByRole('button', { name: /^Level: / });
    const cutaway = openLevelPicker();

    fireEvent.click(cutaway.getByLabelText('Souterrain'));
    expect(levelsOf()).toEqual(new Set(['souterrain']));
    expect(shown()?.slabs.map((s) => s.id)).toEqual(['souterrain:floor']);
    expect(lastScene?.target[1]).toBeCloseTo(0.05);
  });

  it('cuts away the roof to look into the attic', async () => {
    stubApi();
    enterEditMode();
    render(<App />);
    await screen.findByRole('button', { name: /^Level: / });
    const cutaway = openLevelPicker();
    fireEvent.click(cutaway.getByLabelText('Roof'));
    expect(shown()?.roofPlanes).toHaveLength(2);
    expect(levelsOf()).toEqual(new Set(['souterrain', 'ground-floor', 'first-floor']));

    fireEvent.click(cutaway.getByLabelText('First floor (attic)'));
    expect(shown()?.roofPlanes).toEqual([]);
    expect(levelsOf()).toEqual(new Set(['souterrain', 'ground-floor', 'first-floor']));
    fireEvent.click(screen.getByRole('button', { name: 'Add furniture' }));
    expect(await screen.findByText(/Add to First floor \(attic\)/)).toBeInTheDocument();

    fireEvent.click(openLevelPicker().getByLabelText('Roof'));
    expect(shown()?.roofPlanes).toHaveLength(2);
  });

  it('toggles apartments, levels and outdoor areas', async () => {
    stubApi();
    render(<App />);
    await views();
    const apartments = within(await screen.findByRole('group', { name: 'Apartments' }));
    fireEvent.click(apartments.getByRole('checkbox', { name: 'Ground-floor apartment' }));
    expect(levelsOf().has('ground-floor')).toBe(false);

    const levels = within(screen.getByRole('group', { name: 'Hide a level' }));
    fireEvent.click(levels.getByRole('checkbox', { name: 'First floor (attic)' }));
    expect(levelsOf()).toEqual(new Set(['souterrain']));
    expect(shown()?.roofPlanes).toEqual([]);

    const outdoor = within(screen.getByRole('group', { name: 'Outdoor' }));
    fireEvent.click(outdoor.getByRole('checkbox', { name: 'Driveway' }));
    expect(shown()?.outdoorAreas.map((a) => a.id)).not.toContain('driveway');
    fireEvent.click(outdoor.getByRole('checkbox', { name: 'Terrain' }));
    expect(shown()?.terrain).toEqual([]);
  });

  it('renders whichever home is selected, with no renderer changes', async () => {
    const tiny = { ...mockHome, id: 'tiny', name: 'Tiny home', outdoorAreas: [] };
    stubApi([homeSummary('mock-home', 'Mock home'), homeSummary('tiny', 'Tiny home')], { tiny });
    render(<App />);
    await tools();
    fireEvent.change(await screen.findByLabelText('Home'), { target: { value: 'tiny' } });
    await vi.waitFor(() => expect(shown()?.outdoorAreas).toEqual([]));
    expect(window.location.search).toBe('?home=tiny');
  });

  it('shows a hint when there are no homes', async () => {
    stubApi([]);
    render(<App />);
    expect(await screen.findByText(/No homes yet/)).toBeInTheDocument();
  });

  it('says in plain words that a home was not found, the request behind "Details"', async () => {
    stubApi();
    window.history.replaceState(null, '', '/?home=missing');
    render(<App />);
    expect(await screen.findByRole('alert')).toHaveTextContent('This home was not found.');
    expect(screen.queryByText(/API error/)).toBeNull();
    expect(screen.getByText(/GET \/api\/bootstrap failed/)).not.toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Details' }));
    expect(screen.getByText(/Home "missing" not found \(404\)/)).toBeVisible();
  });

  it('says in plain words that the home could not be loaded when the API fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({}, 500)));
    render(<App />);
    expect(await screen.findByRole('alert')).toHaveTextContent(/^The home could not be loaded\./);
    expect(screen.getByText('GET /api/bootstrap failed: 500')).not.toBeVisible();
  });

  describe('walking', () => {
    it('starts walking in first person: the whole building, no panels, no room names', async () => {
      stubApi();
      render(<App />);
      fireEvent.click(await screen.findByRole('button', { name: /Walk and take photos/ }));

      expect(screen.getByRole('application', { name: 'Movement pad' })).toBeInTheDocument();
      expect(screen.queryByRole('region', { name: 'Views' })).not.toBeInTheDocument();
      expect(lastScene?.walk?.view).toBe('first');
      expect(lastScene?.walk?.figure.current).toMatchObject({ levelId: 'souterrain', y: -1.2 });
      expect(screen.getByRole('status', { name: 'Figure location' })).toHaveTextContent(
        /· Souterrain$/,
      );
      expect(levelsOf()).toEqual(new Set(['souterrain', 'ground-floor', 'first-floor']));
      expect(shown()?.roofPlanes).toHaveLength(2);
      expect(lastScene?.labels).toEqual([]);
    });

    it('cuts the building away at the level of the figure in the overview, without room names by default', async () => {
      stubApi();
      render(<App />);
      fireEvent.click(await screen.findByRole('button', { name: /Walk and take photos/ }));
      fireEvent.click(screen.getByRole('button', { name: 'Overview' }));

      expect(lastScene?.walk?.view).toBe('third');
      expect(levelsOf()).toEqual(new Set(['souterrain']));
      expect(shown()?.roofPlanes).toHaveLength(0);
      expect(lastScene?.labels).toEqual([]);
    });

    it('returns to the viewer as it was on exit', async () => {
      stubApi();
      render(<App />);
      await screen.findByRole('button', { name: /^Level: / });
      const cutaway = openLevelPicker();
      fireEvent.click(cutaway.getByLabelText('Ground floor'));
      fireEvent.click(screen.getByRole('button', { name: /Walk and take photos/ }));
      fireEvent.click(screen.getByRole('button', { name: /Exit/ }));

      expect(lastScene?.walk).toBeUndefined();
      expect(screen.getByRole('toolbar', { name: 'Views, Edit and Tools' })).toBeInTheDocument();
      expect(levelsOf()).toEqual(new Set(['souterrain', 'ground-floor']));
    });

    it('saves the magnetic declination of the home from the calibration sheet', async () => {
      vi.stubGlobal('DeviceOrientationEvent', class {});
      stubScreen('portrait');
      const fetchMock = stubApi();
      render(<App />);
      fireEvent.click(await screen.findByRole('button', { name: /Walk and take photos/ }));
      fireEvent.click(screen.getByRole('button', { name: 'Walk options' }));
      fireEvent.click(screen.getByRole('radio', { name: /Sensors/ }));
      fireEvent.click(screen.getByRole('button', { name: 'Calibrate' }));
      const sheet = within(screen.getByRole('region', { name: 'Calibrate the compass' }));
      expect(sheet.getAllByRole('button', { name: /^(Door|Window):/ }).length).toBeGreaterThan(0);
      expect(sheet.getByLabelText(/Magnetic declination/)).toHaveValue(0);

      fireEvent.change(sheet.getByLabelText(/Magnetic declination/), { target: { value: '4' } });
      fireEvent.click(sheet.getByRole('button', { name: 'Save' }));
      expect(await sheet.findByText('Declination saved for this home.')).toBeInTheDocument();
      const puts = () => fetchMock.mock.calls.filter(([, init]) => init?.method === 'PUT');
      expect(puts().map(([url]) => url)).toEqual(['/api/homes/mock-home/settings']);
      expect(JSON.parse(puts()[0]![1]!.body as string)).toEqual({
        version: 0,
        magneticDeclination: {
          value: 4,
          source: 'geodata',
          note: 'From a declination chart or model, entered in the app',
        },
      });

      fireEvent.change(sheet.getByLabelText('Where it is from'), { target: { value: 'measured' } });
      fireEvent.click(sheet.getByRole('button', { name: 'Save' }));
      await waitFor(() => expect(puts()).toHaveLength(2));
      expect(JSON.parse(puts()[1]![1]!.body as string)).toMatchObject({
        version: 1,
        magneticDeclination: { value: 4, source: 'measured' },
      });
      expect(puts().every(([url]) => url === '/api/homes/mock-home/settings')).toBe(true);
      const home = (await (await fetchMock('/api/homes/mock-home')).json()) as typeof mockHome;
      expect(home.building.magneticDeclination).toMatchObject({ value: 4, source: 'measured' });
    });

    it('comes back walking where the shutter was tapped when the camera app reloaded the page', async () => {
      stubApi();
      const first = render(<App />);
      fireEvent.click(await screen.findByRole('button', { name: /Walk and take photos/ }));
      fireEvent.click(screen.getByRole('button', { name: 'Overview' }));
      const figure = { ...lastScene!.walk!.figure.current };
      fireEvent.click(screen.getByLabelText('Take photo'));
      expect(lastScene?.paused).toBe(true);
      const kept = sessionStorage.getItem(WALK_SESSION_KEY);
      expect(JSON.parse(kept!)).toMatchObject({
        v: WALK_SESSION_VERSION,
        value: { homeId: 'mock-home', view: 'third' },
      });
      first.unmount();
      sessionStorage.setItem(WALK_SESSION_KEY, kept!);

      render(<App />);
      expect(await screen.findByRole('application', { name: 'Movement pad' })).toBeInTheDocument();
      expect(lastScene?.walk?.view).toBe('third');
      expect(lastScene?.walk?.figure.current).toMatchObject(figure);
      expect(lastScene?.paused).toBe(false);
      const notice = screen.getByRole('alert');
      expect(notice).toHaveTextContent(/reloaded the page while the camera app was open/);
      expect(notice).toHaveTextContent(/please take it again/);
      fireEvent.click(within(notice).getByRole('button', { name: 'OK' }));
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: /Exit/ }));
      fireEvent.click(screen.getByRole('button', { name: /Walk and take photos/ }));
      expect(screen.getByRole('application', { name: 'Movement pad' })).toBeInTheDocument();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(screen.queryByText(/reloaded the page/)).not.toBeInTheDocument();
    });

    it('prefers the walk of this tab to the ?walk of the address, which a reload keeps', async () => {
      window.history.replaceState(null, '', '/?walk=first');
      const figure = { x: 0.5, z: 1, y: -1.2, levelId: 'souterrain', yaw: 1, pitch: 0 };
      sessionStorage.setItem(
        WALK_SESSION_KEY,
        JSON.stringify({
          v: WALK_SESSION_VERSION,
          value: {
            homeId: 'mock-home',
            view: 'third',
            figure,
            mode: 'manual',
            pending: { figure, sensors: { source: 'manual' }, at: 1 },
            savedAt: Date.now(),
          },
        }),
      );
      stubApi();
      render(<App />);
      expect(await screen.findByRole('application', { name: 'Movement pad' })).toBeInTheDocument();
      expect(lastScene?.walk?.view).toBe('third');
      expect(lastScene?.walk?.figure.current).toMatchObject(figure);
      expect(screen.getByRole('alert')).toHaveTextContent(/please take it again/);
    });

    it('forgets the walk on exit, so a reload then shows the viewer', async () => {
      stubApi();
      render(<App />);
      fireEvent.click(await screen.findByRole('button', { name: /Walk and take photos/ }));
      expect(sessionStorage.getItem(WALK_SESSION_KEY)).not.toBeNull();
      fireEvent.click(screen.getByRole('button', { name: /Exit/ }));
      expect(sessionStorage.getItem(WALK_SESSION_KEY)).toBeNull();
    });

    it('opens walking directly from the address: ?walk=third', async () => {
      window.history.replaceState(null, '', '/?walk=third');
      stubApi();
      render(<App />);
      expect(await screen.findByRole('application', { name: 'Movement pad' })).toBeInTheDocument();
      expect(lastScene?.walk?.view).toBe('third');
    });
  });

  it('opens one surface at a time from the corner; Escape closes it and gives the focus back', async () => {
    stubApi();
    render(<App />);
    await views();
    expect(screen.getByRole('region', { name: 'Views' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Views' })).toHaveAttribute('aria-pressed', 'true');
    await tools();
    expect(screen.queryByRole('region', { name: 'Views' })).toBeNull();
    expect(
      screen.getByRole('region', { name: 'Tools' }).closest('.hud-surface--tools'),
    ).not.toBeNull();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('region', { name: 'Tools' })).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Tools' }));
    await views();
    await views();
    expect(screen.queryByRole('region', { name: 'Views' })).toBeNull();
  });

  it('opens the floor overview from the orientation corner, one surface at a time', async () => {
    stubApi();
    render(<App />);
    await views();
    fireEvent.click(screen.getByRole('button', { name: 'Floor overview' }));
    expect(screen.getByRole('region', { name: 'Floor overview' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Views' })).toBeNull();
    expect(lastScene?.walk).toBeUndefined();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('region', { name: 'Floor overview' })).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Floor overview' }));
  });

  it('opens the scene clock, applies a time to the scene and returns to live', async () => {
    stubApi();
    render(<App />);
    const chip = await screen.findByRole('button', { name: /Scene clock, .* Live/ });
    const target = chip.getAttribute('aria-label')?.includes('22:10') ? '2211' : '2210';
    const startMinute = Number(target.slice(0, 2)) * 60 + Number(target.slice(2));
    expect(chip).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('region', { name: 'Scene clock' })).toBeNull();
    await views();
    fireEvent.click(chip);
    expect(screen.queryByRole('region', { name: 'Views' })).toBeNull();
    const dial = screen.getByRole('region', { name: 'Scene clock' });
    const time = within(dial).getByRole('textbox', { name: 'Scene time in 24-hour format' });
    fireEvent.change(time, { target: { value: target } });
    fireEvent.keyDown(time, { key: 'Enter' });
    expect(chip).toHaveAccessibleName(/Scene clock, .* Simulated/);
    expect(lastScene?.sceneTime?.minute).toBe(startMinute);
    const minutes = within(dial).getByRole('slider', { name: 'Scene minute' });
    fireEvent.keyDown(minutes, { key: 'ArrowRight' });
    expect(lastScene?.sceneTime?.minute).toBe(startMinute + 1);
    fireEvent.click(within(dial).getByRole('button', { name: 'Back to live' }));
    expect(chip).toHaveAccessibleName(/Scene clock, .* Live/);
    fireEvent.keyDown(time, { key: 'Escape' });
    expect(screen.queryByRole('region', { name: 'Scene clock' })).toBeNull();
    expect(chip).toHaveFocus();
  });

  it('has help and the diagnostics in Tools, and Effects and the readout in the Advanced tab of Views', async () => {
    stubApi();
    render(<App />);
    await tools();
    const region = screen.getByRole('region', { name: 'Tools' });
    const menu = within(region);
    const groups = [...region.querySelectorAll('fieldset')];
    expect(groups.map((g) => g.querySelector('legend')?.textContent)).toEqual([
      'Go to',
      'Help',
      'Diagnostics',
    ]);
    const group = (name: string) => within(menu.getByRole('group', { name }));
    expect(group('Go to').getByRole('button', { name: /^Photos/ })).toBeInTheDocument();
    expect(group('Go to').getByRole('button', { name: 'Measure a distance' })).toBeInTheDocument();
    expect(menu.queryByRole('switch', { name: 'Effects' })).toBeNull();
    expect(menu.queryByRole('switch', { name: 'Performance readout' })).toBeNull();
    expect(await group('Help').findByRole('group', { name: 'Gestures' })).toBeInTheDocument();
    expect(region.querySelector('.tools-status ~ .tools-go')).not.toBeNull();
    expect(await menu.findByRole('group', { name: 'Gestures' })).toHaveTextContent('Wheel');
    expect(await menu.findByRole('group', { name: 'Keyboard shortcuts' })).toHaveTextContent(
      'Shift+D',
    );
    expect(menu.getAllByRole('status').map((status) => status.textContent)).toContainEqual(
      expect.stringMatching(/saved|Loading/),
    );
    await views();
    fireEvent.click(screen.getByRole('tab', { name: 'Advanced' }));
    const advanced = within(await screen.findByRole('tabpanel', { name: 'Advanced' }));
    expect(await advanced.findByRole('switch', { name: 'Effects' })).toBeChecked();
    const perf = advanced.getByRole('switch', { name: 'Performance readout' });
    expect(perf).not.toBeChecked();
    fireEvent.click(perf);
    expect(perf).toBeChecked();
    expect(new URLSearchParams(window.location.search).get('perf')).toBe('1');
    fireEvent.click(perf);
    expect(window.location.search).not.toContain('perf');
  });

  it('measures between two points from Tools, by click and by the keyboard’s cross; Escape ends it', async () => {
    stubApi();
    render(<App />);
    await tools();
    fireEvent.click(
      within(screen.getByRole('region', { name: 'Tools' })).getByRole('button', {
        name: 'Measure a distance',
      }),
    );
    expect(screen.queryByRole('region', { name: 'Tools' })).toBeNull();
    const bar = within(screen.getByRole('region', { name: 'Measure' }));
    expect(bar.getByRole('status')).toHaveTextContent('Pick the first point.');
    const aim = bar.getByRole('button', { name: /Pick the point under the cross/ });
    expect(document.activeElement).toBe(aim);
    expect(lastScene?.pieces).toBeUndefined();
    act(() => lastScene!.measure!.onPick(undefined));
    expect(bar.getByRole('status')).toHaveTextContent('Nothing of the model there');
    act(() => lastScene!.measure!.onPick([1, -2.6, 2]));
    expect(bar.getByRole('status')).toHaveTextContent('Pick the second point.');
    expect(screen.getByRole('region', { name: 'Measure' })).toHaveTextContent(
      /x\s*\(east\)\s*1\.00 m/,
    );
    expect(screen.getByRole('region', { name: 'Measure' })).toHaveTextContent(
      /y\s*\(up\)\s*−2\.60 m/,
    );
    const picked: [number, number][] = [];
    lastScene!.measure!.pickRef.current = (x, y) => {
      picked.push([x, y]);
      lastScene!.measure!.onPick([4, -2.6, 6]);
    };
    fireEvent.keyDown(aim, { key: 'ArrowRight' });
    fireEvent.keyDown(aim, { key: 'ArrowUp', shiftKey: true });
    act(() => {
      fireEvent.click(aim);
    });
    expect(picked[0]![0]).toBeCloseTo(0.52);
    expect(picked[0]![1]).toBeCloseTo(0.4);
    expect(bar.getByRole('status')).toHaveTextContent('Distance 5.00 m.');
    expect(lastScene?.measure?.points).toEqual([
      [1, -2.6, 2],
      [4, -2.6, 6],
    ]);
    fireEvent.click(bar.getByRole('button', { name: 'Clear' }));
    expect(lastScene?.measure?.points).toEqual([]);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('region', { name: 'Measure' })).toBeNull();
    expect(lastScene?.measure).toBeUndefined();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Tools' }));
  });

  it('ends the measurement on entering Edit, and has no Measure in Tools there', async () => {
    stubApi();
    render(<App />);
    await tools();
    fireEvent.click(screen.getByRole('button', { name: 'Measure a distance' }));
    act(() => lastScene!.measure!.onPick([0, 0, 0]));
    await enterEditMode();
    expect(screen.queryByRole('region', { name: 'Measure' })).toBeNull();
    expect(lastScene?.measure).toBeUndefined();
    await tools();
    expect(screen.queryByRole('button', { name: 'Measure a distance' })).toBeNull();
  });

  it('routes the viewer’s keys: one Escape layer per press, ? and V open Tools and Views', async () => {
    stubApi();
    render(<App />);
    await screen.findByTestId('scene');
    const key = (k: string, init: KeyboardEventInit = {}) =>
      fireEvent.keyDown(window, { key: k, ...init });
    key('?', { shiftKey: true });
    expect(await screen.findByRole('group', { name: 'Keyboard shortcuts' })).toHaveAttribute(
      'open',
    );
    const room = (await import('./builder/buildHome')).buildHome(mockHome).roomFloors[0]!;
    act(() => lastScene!.pieces!.onSelectRoom!([room.labelAt[0], room.y, room.labelAt[2]]));
    key('Escape');
    expect(screen.queryByRole('region', { name: 'Tools' })).toBeNull();
    expect(lastScene!.roomOutline).toBeDefined();
    const details = screen.getByRole('button', { name: `${room.name}: details` });
    fireEvent.click(details);
    const inspector = screen.getByRole('region', { name: 'Furniture' });
    expect(inspector.closest('.hud-surface--inspector')).not.toBeNull();
    expect(within(inspector).getByRole('button', { name: 'Focus room' })).toBeInTheDocument();
    fireEvent.click(within(inspector).getByRole('button', { name: 'Close inspector' }));
    expect(details).toHaveFocus();
    expect(lastScene!.roomOutline).toBeDefined();
    key('Escape');
    expect(lastScene!.roomOutline).toBeUndefined();
    key('v');
    expect(screen.getByRole('region', { name: 'Views' })).toBeInTheDocument();
    key('Escape');
    key('W', { shiftKey: true });
    expect(lastScene?.walk).toBeDefined();
    key('Escape');
    expect(lastScene?.walk).toBeUndefined();
  });

  describe('pages', () => {
    it('shows the viewer on / with the title of the app', async () => {
      stubApi();
      render(<App />);
      expect(await screen.findByTestId('scene')).toBeInTheDocument();
      expect(document.title).toBe('my-home');
      expect(screen.getByRole('toolbar', { name: 'Mode and level' })).toBeInTheDocument();
      expect(screen.getByRole('toolbar', { name: 'Views, Edit and Tools' })).toBeInTheDocument();
      expect(screen.queryByRole('region', { name: 'Views' })).toBeNull();
    });

    it('shows the catalogue on /catalog, without loading the home or reading ?walk', async () => {
      window.history.replaceState(null, '', '/catalog?walk=first&home=mock-home');
      const fetchMock = stubApi();
      render(<App />);
      expect(await screen.findByRole('heading', { name: 'Catalogue' })).toBeInTheDocument();
      expect(screen.queryByTestId('scene')).not.toBeInTheDocument();
      expect(screen.queryByRole('application', { name: 'Movement pad' })).not.toBeInTheDocument();
      expect(sessionStorage.getItem(WALK_SESSION_KEY)).toBeNull();
      expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(['/api/catalog/usage']);
      await waitFor(() => expect(document.title).toBe('Catalogue · my-home'));
    });

    it('shows a piece page with the name of its type', async () => {
      window.history.replaceState(null, '', '/catalog/furniture/furniture.bed');
      stubApi();
      render(<App />);
      expect(await screen.findByRole('heading', { level: 1, name: 'Bed' })).toBeInTheDocument();
      expect(screen.getByRole('link', { name: '← Catalogue' })).toHaveAttribute('href', '/catalog');
      expect(screen.getByTestId('inspector')).toBeInTheDocument();
      await waitFor(() => expect(document.title).toBe('Bed · my-home'));
    });

    it.each([
      '/nope',
      '/catalog/furniture/furniture.throne',
      '/catalog/openings/furniture.bed',
      '/catalog/outdoor/furniture.bed',
    ])('shows not-found on %s, with a link home', async (path) => {
      window.history.replaceState(null, '', `${path}?home=tiny`);
      stubApi();
      render(<App />);
      expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeInTheDocument();
      expect(screen.getByRole('link', { name: '← Home' })).toHaveAttribute('href', '/?home=tiny');
    });

    it('leaving the viewer mid-load for a page already loaded takes the loading screen away at once', async () => {
      window.history.replaceState(null, '', '/catalog');
      stubApi();
      const first = render(<App />);
      expect(await screen.findByRole('heading', { name: 'Catalogue' })).toBeInTheDocument();
      first.unmount();

      window.history.replaceState(null, '', '/');
      render(<App />);
      await screen.findByTestId('scene');
      expect(document.getElementById('boot')).not.toBeNull();
      await tools();
      fireEvent.click(screen.getByRole('link', { name: 'Catalogue' }));
      expect(await screen.findByRole('heading', { name: 'Catalogue' })).toBeInTheDocument();
      expect(document.getElementById('boot')).toBeNull();
    });

    it('goes from the viewer to the catalogue and back, keeping ?home= only', async () => {
      window.history.replaceState(null, '', '/?home=mock-home&panel=photos');
      stubApi();
      render(<App />);
      expect(await screen.findByRole('region', { name: 'Photos' })).toBeInTheDocument();
      await tools();
      const entry = screen.getByRole('link', { name: 'Catalogue' });
      expect(entry).toHaveAttribute('href', '/catalog?home=mock-home');
      fireEvent.click(entry);
      expect(await screen.findByRole('heading', { name: 'Catalogue' })).toBeInTheDocument();
      expect(screen.queryByTestId('scene')).not.toBeInTheDocument();
      expect(window.location.pathname + window.location.search).toBe('/catalog?home=mock-home');

      fireEvent.click(await screen.findByRole('link', { name: /^Bed/ }));
      expect(await screen.findByRole('heading', { level: 1, name: 'Bed' })).toBeInTheDocument();

      act(() => {
        window.history.replaceState(null, '', '/catalog?home=mock-home');
        window.dispatchEvent(new PopStateEvent('popstate'));
      });
      fireEvent.click(await screen.findByRole('link', { name: '← Home' }));
      expect(await screen.findByTestId('scene')).toBeInTheDocument();
      expect(window.location.search).toBe('?home=mock-home');
      expect(screen.queryByRole('region', { name: 'Photos' })).not.toBeInTheDocument();
      expect(document.title).toBe('my-home');
    });

    it('keeps ?home= when the home is changed', async () => {
      const tiny = { ...mockHome, id: 'tiny', name: 'Tiny home', outdoorAreas: [] };
      stubApi([homeSummary('mock-home', 'Mock home'), homeSummary('tiny', 'Tiny home')], { tiny });
      render(<App />);
      await tools();
      fireEvent.change(await screen.findByLabelText('Home'), { target: { value: 'tiny' } });
      await vi.waitFor(() => expect(shown()?.outdoorAreas).toEqual([]));
      await tools();
      await vi.waitFor(() =>
        expect(screen.getByRole('link', { name: 'Catalogue' })).toHaveAttribute(
          'href',
          '/catalog?home=tiny',
        ),
      );
    });
  });
});
