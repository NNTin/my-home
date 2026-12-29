import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import '../home-viewer/home-viewer';
import type { SceneProps } from '../scene/Scene';
import { fakeApi, homeSummary } from '../test/fakeApi';
import { openLevelPicker, shownScene, stubScreen } from '../test/screen';

let lastScene: SceneProps | undefined;
vi.mock('../scene/Scene', () => ({
  Scene: (props: SceneProps) => {
    lastScene = props;
    return <div data-testid="scene" />;
  },
}));

function wallTops(scene: SceneProps['scene'], levelId = 'souterrain') {
  const base = scene.levels.find((l) => l.id === levelId)!.elevation;
  const tops = scene.wallFaces
    .filter((f) => f.levelId === levelId && f.part === 'top')
    .map((f) => Math.round((f.center[1] + f.outline[0]![1] - base) * 100) / 100);
  return { low: tops.filter((t) => t < 1.5).length, highest: Math.max(...tops) };
}

const fetchWrites = () =>
  vi
    .mocked(fetch)
    .mock.calls.filter(([, init]) => init?.method !== undefined && init.method !== 'GET').length;

const levelsShown = () => new Set(lastScene && shownScene(lastScene).walls.map((w) => w.levelId));
const query = () => Object.fromEntries(new URLSearchParams(window.location.search));

async function open(path: string) {
  fakeApi({ homes: [homeSummary('mock-home', 'Mock home')], models: {} });
  window.history.replaceState(null, '', path);
  render(<App />);
  await screen.findByTestId('scene');
  const button = screen.queryByRole('button', { name: 'Views' });
  if (button?.getAttribute('aria-pressed') === 'false') fireEvent.click(button);
  return within(await screen.findByRole('group', { name: 'Views' }, { timeout: 10_000 }));
}

async function viewsGroup() {
  const button = screen.queryByRole('button', { name: 'Views' });
  if (button?.getAttribute('aria-pressed') === 'false') fireEvent.click(button);
  return within(await screen.findByRole('group', { name: 'Views' }));
}

function setCut(views: ReturnType<typeof within>, value: string) {
  act(() => {
    const slider = views.getByRole('slider', { name: 'Cut at' }) as HTMLElement & { value: string };
    slider.value = value;
    fireEvent.input(slider);
  });
}

describe('named views in the viewer', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
    sessionStorage.clear();
    lastScene = undefined;
    window.history.replaceState(null, '', '/');
  });

  it('the free view is as it was: the sky, the free rig, no letters and no room names', async () => {
    const views = await open('/');
    expect(views.getByRole('radio', { name: 'Free' })).toHaveAttribute('aria-checked', 'true');
    expect(lastScene).toMatchObject({ rigView: undefined, backdrop: undefined, busy: false });
    expect(lastScene?.markers).toHaveLength(4);
    expect(lastScene?.lettersHidden).toBe(true);
    expect(lastScene?.labels).toEqual([]);
    expect(screen.getByRole('switch', { name: 'Room names' })).not.toBeChecked();
    expect(screen.getByRole('switch', { name: 'Compass letters' })).not.toBeChecked();
    expect(views.queryByLabelText('Backdrop')).toBeNull();
    expect(window.location.search).toBe('');
  });

  it('room names and compass letters switch on and off each on their own', async () => {
    await open('/');
    fireEvent.click(screen.getByRole('switch', { name: 'Room names' }));
    expect(lastScene?.labels.length).toBeGreaterThan(0);
    expect(lastScene?.lettersHidden).toBe(true);
    fireEvent.click(screen.getByRole('switch', { name: 'Compass letters' }));
    expect(lastScene?.lettersHidden).toBe(false);
    expect(lastScene?.labels.length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('switch', { name: 'Room names' }));
    expect(lastScene?.labels).toEqual([]);
    expect(lastScene?.lettersHidden).toBe(false);
    fireEvent.click(screen.getByRole('switch', { name: 'Compass letters' }));
    expect(lastScene?.lettersHidden).toBe(true);
  });

  it('hides the ceiling lights by default, and the switch shows them again on this device', async () => {
    await open('/');
    const lights = screen.getByRole('switch', { name: 'Ceiling lights' });
    expect(lights).not.toBeChecked();
    expect(lastScene?.looks?.ceilingLights).toBe(false);
    fireEvent.click(lights);
    expect(screen.getByRole('switch', { name: 'Ceiling lights' })).toBeChecked();
    expect(lastScene?.looks?.ceilingLights).toBe(true);
    expect(localStorage.getItem('my-home.ceiling-lights')).toBe('on');
    expect(window.location.search).toBe('');
    fireEvent.click(screen.getByRole('switch', { name: 'Ceiling lights' }));
    expect(lastScene?.looks?.ceilingLights).toBe(false);
    expect(localStorage.getItem('my-home.ceiling-lights')).toBe('off');
  });

  it('a named view keeps its clean look and gives both choices back when it closes', async () => {
    const views = await open('/?hints=off');
    fireEvent.click(screen.getByRole('switch', { name: 'Room names' }));
    fireEvent.click(screen.getByRole('switch', { name: 'Compass letters' }));
    fireEvent.click(views.getByRole('radio', { name: 'Cutaway' }));
    expect(lastScene).toMatchObject({ lettersHidden: true, labels: [] });
    expect(screen.getByRole('switch', { name: 'Room names' })).toBeChecked();
    expect(screen.getByRole('switch', { name: 'Compass letters' })).toBeChecked();
    act(() => lastScene?.onOrbit?.());
    expect(lastScene?.lettersHidden).toBe(false);
    expect(lastScene?.labels.length).toBeGreaterThan(0);
    fireEvent.click(views.getByRole('radio', { name: 'Free' }));
    expect(lastScene?.lettersHidden).toBe(false);
    expect(lastScene?.labels.length).toBeGreaterThan(0);
    expect(screen.getByRole('switch', { name: 'Room names' })).toBeChecked();
  });

  it('?view=cutaway opens the cutaway of a level: its camera, studio backdrop, no letters or names', async () => {
    await open('/?view=cutaway&level=ground-floor&quality=fast');
    expect(levelsShown()).toEqual(new Set(['souterrain', 'ground-floor']));
    expect(lastScene).toMatchObject({
      rigView: { kind: 'cutaway' },
      backdrop: 'studio-light',
      lettersHidden: true,
      labels: [],
      busy: false,
      quality: 'fast',
    });
    expect(lastScene?.frame).toMatchObject({ fov: 20 });
    expect(query()).toEqual({ view: 'cutaway', level: 'ground-floor', quality: 'fast' });
  });

  it('the view is not settled before its chunk has opened it', async () => {
    fakeApi({ homes: [homeSummary('mock-home', 'Mock home')], models: {} });
    window.history.replaceState(null, '', '/?view=eye');
    render(<App />);
    await screen.findByTestId('scene');
    if (lastScene?.rigView === undefined) expect(lastScene?.busy).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Views' }));
    await screen.findByRole('group', { name: 'Views' }, { timeout: 10_000 });
    expect(lastScene).toMatchObject({ rigView: { kind: 'eye' }, busy: false });
  });

  it('orbiting away leaves the view: the address drops it, its look stays until "Free"', async () => {
    const views = await open('/?view=cutaway&hints=off');
    const before = lastScene?.frame?.key;
    act(() => lastScene?.onOrbit?.());
    expect(query()).toEqual({ hints: 'off' });
    expect(lastScene?.lettersHidden).toBe(true);
    expect(lastScene?.labels).toEqual([]);
    expect(lastScene).toMatchObject({ rigView: { kind: 'cutaway' }, backdrop: 'studio-light' });
    expect(lastScene?.frame?.key).toBe(before);
    expect(views.getByRole('radio', { name: 'Cutaway' })).toHaveAttribute('aria-checked', 'true');

    fireEvent.click(views.getByRole('radio', { name: 'Free' }));
    expect(lastScene).toMatchObject({ rigView: undefined, backdrop: undefined });
    expect(levelsShown()).toEqual(new Set(['souterrain']));
  });

  it('the control opens a view and writes its address; another view replaces it', async () => {
    const views = await open('/?hints=off');
    fireEvent.click(views.getByRole('radio', { name: 'Eye level' }));
    expect(query()).toMatchObject({ hints: 'off', view: 'eye', room: 'souterrain-hallway' });
    expect(lastScene).toMatchObject({ rigView: { kind: 'eye' }, backdrop: 'studio-light' });
    expect(lastScene?.frame).toMatchObject({ fov: 70 });
    expect(levelsShown()).toEqual(new Set(['souterrain', 'ground-floor', 'first-floor']));

    fireEvent.change(views.getByLabelText('Room'), { target: { value: 'souterrain-kitchen' } });
    expect(query()).toMatchObject({ view: 'eye', room: 'souterrain-kitchen' });

    fireEvent.click(views.getByRole('radio', { name: 'Cutaway' }));
    expect(query()).toEqual({ hints: 'off', view: 'cutaway', level: 'souterrain' });
    expect(levelsShown()).toEqual(new Set(['souterrain']));

    fireEvent.click(views.getByRole('radio', { name: 'Free' }));
    expect(query()).toEqual({ hints: 'off' });
    expect(levelsShown()).toEqual(new Set(['souterrain']));
  });

  it('a cutaway link is focused, has no focus switch, and changes the view and nothing else', async () => {
    const views = await open('/?view=cutaway&hints=off&backdrop=studio-dark');
    expect(views.queryByRole('switch', { name: 'Apartment focus' })).toBeNull();
    expect(query()).toEqual({
      hints: 'off',
      backdrop: 'studio-dark',
      view: 'cutaway',
      level: 'souterrain',
    });
    expect(lastScene?.visibility).toMatchObject({ showTerrain: false });
    expect(lastScene?.frame?.corners).toHaveLength(8);
    const whole = wallTops(lastScene!.scene);
    expect(whole.low).toBeGreaterThan(0);
    expect(whole.highest).toBeGreaterThan(2);
    expect(lastScene).toMatchObject({ rigView: { kind: 'cutaway' }, backdrop: 'studio-dark' });
    expect(screen.getByRole('button', { name: 'Level: Souterrain' })).toBeInTheDocument();
    const model = JSON.stringify(lastScene?.scene.roomFloors);
    const writes = fetchWrites();

    fireEvent.click(openLevelPicker().getByLabelText('Ground floor'));
    fireEvent.click(openLevelPicker().getByLabelText('Souterrain'));
    expect(wallTops(lastScene!.scene)).toEqual(whole);
    expect(JSON.stringify(lastScene?.scene.roomFloors)).toBe(model);
    expect(fetchWrites()).toBe(writes);
  });

  it('the level button is the one place to choose the level of a cutaway, and the address follows it both ways', async () => {
    const views = await open('/?view=cutaway&level=ground-floor&hints=off');
    expect(views.queryByLabelText('Level')).toBeNull();
    expect(screen.getByRole('button', { name: 'Level: Ground floor' })).toBeInTheDocument();
    expect(openLevelPicker().getByLabelText('Ground floor')).toBeChecked();
    const before = lastScene?.frame?.key;

    fireEvent.click(openLevelPicker().getByLabelText('First floor (attic)'));
    expect(query()).toEqual({ hints: 'off', view: 'cutaway', level: 'first-floor' });
    expect(screen.getByRole('button', { name: 'Level: First floor (attic)' })).toBeInTheDocument();
    expect(levelsShown()).toEqual(new Set(['souterrain', 'ground-floor', 'first-floor']));
    expect(lastScene).toMatchObject({ rigView: { kind: 'cutaway' }, backdrop: 'studio-light' });
    expect(lastScene?.frame?.key).not.toBe(before);

    fireEvent.click(openLevelPicker().getByLabelText('Souterrain'));
    expect(query()).toEqual({ hints: 'off', view: 'cutaway', level: 'souterrain' });
    expect(levelsShown()).toEqual(new Set(['souterrain']));
    const cutaway = await viewsGroup();
    expect(cutaway.getByRole('radio', { name: 'Cutaway' })).toHaveAttribute('aria-checked', 'true');

    fireEvent.click(openLevelPicker().getByLabelText('Roof'));
    expect(query()).toEqual({ hints: 'off' });
  });

  it.each(['souterrain', 'ground-floor', 'first-floor'])(
    'the cutaway of %s frames its walls, lowers its front walls and hides the site',
    async (levelId) => {
      await open(`/?view=cutaway&level=${levelId}&hints=off`);
      expect(query()).toEqual({ hints: 'off', view: 'cutaway', level: levelId });
      expect(lastScene?.visibility).toMatchObject({ showTerrain: false });
      expect(lastScene?.frame?.corners).toHaveLength(8);
      const tops = wallTops(lastScene!.scene, levelId);
      expect(tops.low).toBeGreaterThan(0);
      expect(tops.highest).toBeGreaterThan(2);
    },
  );

  it('Free → Cutaway opens on the floor the level button shows after the floor changed in a cutaway', async () => {
    const views = await open('/?hints=off');
    fireEvent.click(views.getByRole('radio', { name: 'Cutaway' }));
    expect(query()).toMatchObject({ view: 'cutaway', level: 'souterrain' });
    fireEvent.click(openLevelPicker().getByLabelText('Ground floor'));
    expect(query()).toMatchObject({ view: 'cutaway', level: 'ground-floor' });
    fireEvent.click((await viewsGroup()).getByRole('radio', { name: 'Free' }));
    expect(query()).toEqual({ hints: 'off' });
    expect(lastScene?.rigView).toBeUndefined();
    expect(screen.getByRole('button', { name: 'Level: Ground floor' })).toBeInTheDocument();
    expect(levelsShown()).toEqual(new Set(['souterrain', 'ground-floor']));
    fireEvent.click((await viewsGroup()).getByRole('radio', { name: 'Cutaway' }));
    expect(query()).toEqual({ hints: 'off', view: 'cutaway', level: 'ground-floor' });
  });

  it('Roof → Cutaway → Free brings the roof back', async () => {
    await open('/?hints=off');
    fireEvent.click(openLevelPicker().getByLabelText('Roof'));
    expect(screen.getByRole('button', { name: 'Level: Roof' })).toBeInTheDocument();
    fireEvent.click((await viewsGroup()).getByRole('radio', { name: 'Cutaway' }));
    expect(query()).toEqual({ hints: 'off', view: 'cutaway', level: 'first-floor' });
    fireEvent.click((await viewsGroup()).getByRole('radio', { name: 'Free' }));
    expect(query()).toEqual({ hints: 'off' });
    expect(screen.getByRole('button', { name: 'Level: Roof' })).toBeInTheDocument();
  });

  it('a floor chosen after orbiting a cutaway re-cuts at it, and Free → Cutaway keeps it', async () => {
    await open('/?view=cutaway&level=souterrain&hints=off');
    act(() => lastScene?.onOrbit?.());
    const before = lastScene?.frame?.key;
    fireEvent.click(openLevelPicker().getByLabelText('First floor (attic)'));
    expect(query()).toEqual({ hints: 'off', view: 'cutaway', level: 'first-floor' });
    expect(lastScene?.frame?.key).not.toBe(before);
    expect(wallTops(lastScene!.scene, 'first-floor').low).toBeGreaterThan(0);
    fireEvent.click((await viewsGroup()).getByRole('radio', { name: 'Free' }));
    expect(query()).toEqual({ hints: 'off' });
    expect(screen.getByRole('button', { name: 'Level: First floor (attic)' })).toBeInTheDocument();
    fireEvent.click((await viewsGroup()).getByRole('radio', { name: 'Cutaway' }));
    expect(query()).toEqual({ hints: 'off', view: 'cutaway', level: 'first-floor' });
  });

  it('a floor chosen after orbiting a cutaway stays on the level button through Free', async () => {
    await open('/?view=cutaway&level=souterrain&hints=off');
    act(() => lastScene?.onOrbit?.());
    fireEvent.click(openLevelPicker().getByLabelText('Ground floor'));
    fireEvent.click((await viewsGroup()).getByRole('radio', { name: 'Free' }));
    expect(lastScene?.rigView).toBeUndefined();
    expect(screen.getByRole('button', { name: 'Level: Ground floor' })).toBeInTheDocument();
    fireEvent.click((await viewsGroup()).getByRole('radio', { name: 'Cutaway' }));
    expect(query()).toEqual({ hints: 'off', view: 'cutaway', level: 'ground-floor' });
  });

  it('changing what is shown under Show / hide leaves the view', async () => {
    await open('/?view=cutaway&level=ground-floor');
    const levels = within(screen.getByRole('group', { name: 'Hide a level' }));
    fireEvent.click(levels.getByRole('checkbox', { name: 'Ground floor' }));
    expect(window.location.search).toBe('');
    expect(lastScene?.rigView).toEqual({ kind: 'cutaway' });
    expect(levelsShown()).toEqual(new Set(['souterrain']));
  });

  it('the backdrop is chosen in the Environment tab and kept, or by ?backdrop= for a visit', async () => {
    await open('/?backdrop=studio-dark');
    expect(lastScene?.backdrop).toBe('studio-dark');
    expect(screen.getByRole('button', { name: 'Views' })).toHaveAttribute('tone', 'light');
    fireEvent.click(screen.getByRole('tab', { name: 'Environment' }));
    const backdrop = await screen.findByLabelText('Backdrop');
    expect(backdrop).toHaveValue('studio-dark');
    fireEvent.change(backdrop, { target: { value: 'studio-light' } });
    expect(lastScene?.backdrop).toBe('studio-light');
    expect(screen.getByRole('button', { name: 'Views' })).toHaveAttribute('tone', 'dark');
    fireEvent.change(backdrop, { target: { value: 'sky' } });
    expect(JSON.parse(localStorage.getItem('my-home.graphics') ?? 'null')).toEqual({
      v: 1,
      value: { backdrop: 'sky' },
    });
    fireEvent.click(screen.getByRole('tab', { name: 'View' }));
    fireEvent.click(
      within(await screen.findByRole('group', { name: 'Views' })).getByRole('radio', {
        name: 'Cutaway',
      }),
    );
    expect(lastScene?.backdrop).toBe('sky');
    fireEvent.click(screen.getByRole('tab', { name: 'Environment' }));
    fireEvent.change(await screen.findByLabelText('Backdrop'), { target: { value: '' } });
    expect(lastScene?.backdrop).toBe('studio-light');
  });

  it('with ?focus= the view gives its look and field of view, and the camera frames the use', async () => {
    await open('/?view=cutaway&focus=souterrain-kitchen-window');
    expect(lastScene).toMatchObject({ rigView: { kind: 'cutaway' }, backdrop: 'studio-light' });
    expect(lastScene?.frame?.fov).toBe(20);
    expect(lastScene?.frame?.radius).toBeLessThan(2);
  });

  it('with ?walk= the walk comes first; the view opens when it is left', async () => {
    fakeApi({ homes: [homeSummary('mock-home', 'Mock home')], models: {} });
    window.history.replaceState(null, '', '/?view=cutaway&walk=third');
    render(<App />);
    await screen.findByRole('button', { name: /Exit|Leave|Done/ });
    await act(() => import('./render-views'));
    expect(lastScene?.walk).toBeDefined();
    expect(lastScene?.rigView).toBeUndefined();
    expect(lastScene?.busy).toBe(false);
    expect(query()).toMatchObject({ view: 'cutaway' });
    fireEvent.click(screen.getByRole('button', { name: /Exit|Leave|Done/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Views' }));
    await screen.findByRole('group', { name: 'Views' });
    expect(lastScene).toMatchObject({ rigView: { kind: 'cutaway' }, walk: undefined });
    expect(lastScene?.frame).toMatchObject({ fov: 20 });
  });

  it('?view=section cuts the whole house; the slider moves the cut and the address follows', async () => {
    const views = await open('/?view=section&look=east&at=2&quality=fast');
    expect(lastScene).toMatchObject({
      rigView: { kind: 'section', look: 'east' },
      backdrop: 'studio-light',
      lettersHidden: true,
      labels: [],
    });
    expect(lastScene?.frame).toMatchObject({ fov: 25, from: [-1, 0, expect.closeTo(0)] });
    expect(levelsShown()).toEqual(new Set(['souterrain', 'ground-floor', 'first-floor']));
    const before = lastScene?.frame?.key;
    setCut(views, '3.5');
    expect(query()).toEqual({ view: 'section', look: 'east', at: '3.5', quality: 'fast' });
    expect(lastScene?.frame?.key).toBe(before);
    fireEvent.change(views.getByLabelText('Looking'), { target: { value: 'south' } });
    expect(query()).toMatchObject({ view: 'section', look: 'south' });
    expect(lastScene?.frame?.key).not.toBe(before);
    expect(lastScene?.rigView).toEqual({ kind: 'section', look: 'south' });
  });

  it('a cut that was left by orbiting can still be moved, without taking the camera back', async () => {
    const views = await open('/?view=section');
    act(() => lastScene?.onOrbit?.());
    expect(window.location.search).toBe('');
    const before = lastScene?.frame?.key;
    setCut(views, '1');
    expect(lastScene?.frame?.key).toBe(before);
    expect(window.location.search).toBe('');
    expect(lastScene?.rigView).toEqual({ kind: 'section', look: 'north' });
  });

  it('on a phone the control is in the View tab and "Reset view" goes back to the free view', async () => {
    stubScreen('portrait');
    const views = await open('/?panel=view&hints=off');
    fireEvent.click(views.getByRole('radio', { name: 'Cutaway' }));
    expect(lastScene?.rigView).toEqual({ kind: 'cutaway' });
    expect(query()).toMatchObject({ view: 'cutaway' });
    fireEvent.click(screen.getByRole('button', { name: /Reset view/ }));
    expect(lastScene?.rigView).toBeUndefined();
    expect(query()).not.toHaveProperty('view');
  });
});
