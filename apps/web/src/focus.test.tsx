import { fovAt, type HomeActor, LevelId, REST_PTZ, RoomId, typeId } from '@my-home/shared';
import { lensView, lookStore } from './cameras/look';
import { ptzStore } from './cameras/ptz-store';
import { actorOf } from './actors/actor';
import { actorStore } from './actors/store';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import './home-viewer/home-viewer';
import { enterEditMode } from './test/editMode';
import { frameFor, piecePageHref, scenePieces } from './placements/focus';
import { buildHome } from './builder/buildHome';
import type { SceneProps } from './scene/Scene';
import { fakeApi } from './test/fakeApi';
import { pass, fakeTime } from './test/time';
import { mockHome, testPlacement } from './test/fixtures';
import { shownScene, stubScreen } from './test/screen';

fakeTime();

let lastScene: SceneProps | undefined;
const shown = () => lastScene && shownScene(lastScene);
vi.mock('./scene/Scene', () => ({
  Scene: (props: SceneProps) => {
    lastScene = props;
    return <div data-testid="scene" />;
  },
}));

const WINDOW = 'souterrain-kitchen-window';
const panel = () => within(screen.getByRole('region', { name: 'Furniture' }));

async function openAt(search: string, options?: Parameters<typeof fakeApi>[0]) {
  window.history.replaceState(null, '', `/${search}`);
  const api = fakeApi(options);
  render(<App />);
  await screen.findByTestId('scene');
  await vi.waitFor(() => expect(api.calls('GET', /\/api\/bootstrap/).length).toBeGreaterThan(0));
  await act(() => pass(20));
}

afterEach(() => {
  actorStore.setActors([]);
  vi.unstubAllGlobals();
  localStorage.clear();
  lastScene = undefined;
  window.history.replaceState(null, '', '/');
  ptzStore.clear();
});

const sceneNow = () => {
  if (!lastScene) throw new Error('no scene yet');
  return lastScene;
};

const CAMERA = 'souterrain-emeet-pixy-1';
const camera = () =>
  testPlacement({
    id: CAMERA,
    typeId: typeId('electric.emeet-pixy'),
    name: 'Work room · left camera',
    roomId: RoomId.parse('souterrain-bedroom'),
    position: { x: -3.5, z: 2 },
    params: { homePan: -30 },
  });
const ptzOf = () => within(screen.getByRole('group', { name: 'Pan, tilt and zoom' }));

describe('a camera', () => {
  it('?camera= selects it and opens its PTZ panel, and &ptz= sets its state', async () => {
    await openAt(`?camera=${CAMERA}&ptz=40,10,1.2`, { placements: [camera(), testPlacement()] });
    await vi.waitFor(() => expect(lastScene?.furniture.find((f) => f.selected)?.id).toBe(CAMERA));
    expect(ptzOf().getByText('40° right')).toBeInTheDocument();
    expect(ptzOf().getByText('10° up')).toBeInTheDocument();
    expect(sceneNow().frame).toBeDefined();
  });

  it('starts at its home position without &ptz=, and says so for an unknown camera', async () => {
    await openAt(`?camera=${CAMERA}`, { placements: [camera()] });
    expect(await screen.findByText('30° left')).toBeInTheDocument();
    cleanup();
    await openAt('?camera=souterrain-emeet-pixy-9', { placements: [camera()] });
    expect(await screen.findByRole('alert')).toHaveTextContent('Not found in this home');
  });

  it('opens its panel when a click selects it, and no panel for another piece', async () => {
    await openAt('?hints=off', { placements: [camera(), testPlacement()] });
    act(() => sceneNow().handlers.onSelect('souterrain-bed-1'));
    expect(screen.queryByRole('group', { name: 'Pan, tilt and zoom' })).toBeNull();
    act(() => sceneNow().handlers.onSelect(CAMERA));
    fireEvent.click(ptzOf().getByRole('button', { name: 'Pan right' }));
    const placed = sceneNow().furniture.find((f) => f.id === CAMERA)?.camera;
    if (!placed) throw new Error('the camera has no capability in the scene');
    expect(ptzStore.of(CAMERA, placed)).toEqual({ pan: -25, tilt: 0, zoom: 1 });
    expect(screen.queryByRole('button', { name: 'Set as home' })).toBeNull();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('group', { name: 'Pan, tilt and zoom' })).toBeNull();
  });

  it('&look=through shows its view from the lens, without its selection, and Escape leaves it', async () => {
    await openAt(`?camera=${CAMERA}&look=through&ptz=0,0,1`, { placements: [camera()] });
    await vi.waitFor(() => expect(sceneNow().viewpoint?.near).toBe(0.02));
    const placed = sceneNow().furniture.find((f) => f.id === CAMERA);
    if (!placed?.camera) throw new Error('the camera has no capability in the scene');
    expect(sceneNow().viewpoint).toEqual(lensView(placed, REST_PTZ, placed.camera.capability));
    expect(placed.selected).toBe(false);
    expect(sceneNow().photoMarkers).toEqual([]);
    expect(screen.getByRole('region', { name: "The camera's view" })).toBeInTheDocument();
    fireEvent.click(ptzOf().getByRole('button', { name: 'Zoom in' }));
    expect(sceneNow().viewpoint?.fovH).toBeCloseTo(
      (fovAt(1.1, placed.camera.capability).horizontal * Math.PI) / 180,
      9,
    );
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('region', { name: "The camera's view" })).toBeNull();
    expect(sceneNow().viewpoint).toBeUndefined();
    expect(sceneNow().furniture.find((f) => f.selected)?.id).toBe(CAMERA);
    expect(ptzOf().getByRole('button', { name: 'Look through' })).toBeInTheDocument();
  });

  it('opens and leaves the view from its panel', async () => {
    await openAt('?hints=off', { placements: [camera()] });
    act(() => sceneNow().handlers.onSelect(CAMERA));
    fireEvent.click(ptzOf().getByRole('button', { name: 'Look through' }));
    expect(sceneNow().viewpoint?.near).toBe(0.02);
    fireEvent.click(ptzOf().getByRole('button', { name: 'Leave this view' }));
    expect(sceneNow().viewpoint).toBeUndefined();
    expect(lookStore.looking()).toBeUndefined();
  });

  it('leaves the view when the camera looked through is deleted', async () => {
    await openAt('?hints=off', { placements: [camera()] });
    enterEditMode();
    act(() => sceneNow().handlers.onSelect(CAMERA));
    const chosen = sceneNow().visibility;
    fireEvent.click(ptzOf().getByRole('button', { name: 'Look through' }));
    expect(sceneNow().visibility).not.toEqual(chosen);
    fireEvent.keyDown(window, { key: 'Delete' });
    await vi.waitFor(() => expect(sceneNow().furniture.some((f) => f.id === CAMERA)).toBe(false));
    expect(lookStore.looking()).toBeUndefined();
    expect(sceneNow().viewpoint).toBeUndefined();
    expect(sceneNow().visibility).toEqual(chosen);
    expect(screen.queryByRole('region', { name: "The camera's view" })).toBeNull();
  });

  it('leaves the view when the placement of the camera looked through is undone', async () => {
    await openAt('?hints=off', { placements: [camera()] });
    enterEditMode();
    act(() => sceneNow().handlers.onSelect(CAMERA));
    fireEvent.keyDown(window, { key: 'D', shiftKey: true });
    await vi.waitFor(() => expect(sceneNow().furniture).toHaveLength(2));
    await act(() => pass(20));
    const copy = sceneNow().furniture.find((f) => f.id !== CAMERA);
    if (!copy) throw new Error('no copy of the camera');
    act(() => sceneNow().handlers.onSelect(copy.id));
    fireEvent.click(ptzOf().getByRole('button', { name: 'Look through' }));
    expect(lookStore.looking()).toBe(copy.id);
    fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
    await vi.waitFor(() => expect(sceneNow().furniture).toHaveLength(1));
    expect(lookStore.looking()).toBeUndefined();
    expect(sceneNow().viewpoint).toBeUndefined();
    expect(sceneNow().photoMarkers).toEqual([]);
    expect(screen.queryByRole('region', { name: "The camera's view" })).toBeNull();
  });

  it('leaves the view when Tools or a link focuses another piece', async () => {
    await openAt('?hints=off', { placements: [camera(), testPlacement()] });
    act(() => sceneNow().handlers.onSelect(CAMERA));
    fireEvent.click(ptzOf().getByRole('button', { name: 'Look through' }));
    expect(sceneNow().viewpoint?.near).toBe(0.02);
    fireEvent.click(screen.getByRole('button', { name: 'Tools' }));
    const cameras = within(screen.getByRole('group', { name: 'Cameras' }));
    fireEvent.click(cameras.getByRole('button', { name: /Work room · left camera/ }));
    expect(lookStore.looking()).toBeUndefined();
    expect(sceneNow().viewpoint).toBeUndefined();
    expect(screen.queryByRole('region', { name: "The camera's view" })).toBeNull();
  });

  it('is in the Cameras list of Tools, which selects it without finding it in 3D', async () => {
    await openAt('?hints=off', { placements: [camera(), testPlacement()] });
    fireEvent.click(screen.getByRole('button', { name: 'Tools' }));
    const cameras = within(screen.getByRole('group', { name: 'Cameras' }));
    expect(cameras.getAllByRole('button').map((b) => b.textContent?.trim())).toEqual([
      'Work room · left camera',
    ]);
    fireEvent.click(cameras.getByRole('button', { name: /Work room · left camera/ }));
    expect(sceneNow().furniture.find((f) => f.selected)?.id).toBe(CAMERA);
    expect(ptzOf().getByText('30° left')).toBeInTheDocument();
  });
});

describe('?focus=<useId>', () => {
  it('frames an opening, cuts away to its level, highlights and selects it', async () => {
    await openAt(`?focus=${WINDOW}`);
    const piece = scenePieces(buildHome(mockHome)).get(WINDOW)!;
    await vi.waitFor(() => expect(lastScene?.frame).toBeDefined());
    expect(lastScene!.frame).toMatchObject({ center: piece.center, radius: piece.radius });
    expect(lastScene!.frame!.from[2]).toBeLessThan(0);
    expect(shown()!.openings.every((o) => o.levelId === 'souterrain')).toBe(true);
    expect(lastScene!.pieces?.highlightId).toBe(WINDOW);
    const chip = panel().getByLabelText('Selected piece');
    expect(chip).toHaveTextContent('Kitchen · back window (Casement window)');
    expect(within(chip).getByRole('link', { name: /Open piece page/ })).toHaveAttribute(
      'href',
      `/catalog/openings/window.casement?home=mock-home#use=${WINDOW}`,
    );
  });

  it('frames and selects a placement once the placements are loaded', async () => {
    await openAt('?focus=souterrain-bed-1', { placements: [testPlacement()] });
    await vi.waitFor(() => expect(lastScene?.frame).toBeDefined());
    expect(lastScene!.furniture.find((f) => f.selected)?.id).toBe('souterrain-bed-1');
    expect(lastScene!.frame!.center[0]).toBe(-3);
    expect(lastScene!.frame!.from[1]).toBeGreaterThan(0.8);
    expect(panel().getByLabelText('Selected item')).toHaveTextContent('Bedroom · Bed');
  });

  it('says so for an id that is not in this home', async () => {
    await openAt('?focus=nope');
    expect(await screen.findByRole('alert')).toHaveTextContent('Not found in this home');
    expect(lastScene!.frame).toBeUndefined();
  });

  it('walking wins over focus', async () => {
    await openAt(`?walk=first&focus=${WINDOW}`);
    expect(lastScene!.walk).toBeDefined();
    expect(lastScene!.frame).toBeUndefined();
    expect(lastScene!.pieces).toBeUndefined();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('picking a window, door or gate', () => {
  it('selects it with a chip and a link to its piece page; furniture selection is cleared', async () => {
    await openAt('', { placements: [testPlacement()] });
    act(() => lastScene!.handlers.onSelect('souterrain-bed-1'));
    act(() => lastScene!.pieces!.onSelectPiece('souterrain-living-door'));
    expect(lastScene!.furniture.some((f) => f.selected)).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Living room door: details' }));
    expect(panel().getByRole('heading', { name: 'Living room door' })).toBeInTheDocument();
    expect(panel().getByLabelText('Selected piece')).toHaveTextContent('Interior door');
    expect(lastScene!.pieces?.highlightId).toBe('souterrain-living-door');
    act(() => lastScene!.pieces!.onSelectPiece(undefined));
    expect(screen.queryByLabelText('Selected piece')).toBeNull();
    expect(screen.queryByRole('region', { name: 'Furniture' })).toBeNull();
  });
});

describe('picking a room', () => {
  it('selects the room under a click on its floor: outline, label, inspector, Focus room', async () => {
    await openAt('?hints=off');
    const room = buildHome(mockHome).roomFloors.find((r) => r.name === 'Living room')!;
    act(() => lastScene!.pieces!.onSelectRoom!([room.labelAt[0], room.y, room.labelAt[2]]));
    expect(lastScene!.roomOutline?.outline).toEqual(room.outline);
    act(() => lastScene!.pieces!.onSelectPiece(undefined));
    expect(lastScene!.roomOutline?.outline).toEqual(room.outline);
    fireEvent.click(screen.getByRole('button', { name: 'Living room: details' }));
    const selected = within(panel().getByLabelText('Selected room'));
    expect(selected.getByText('Living room')).toBeInTheDocument();
    const before = lastScene!.frame?.key ?? 0;
    fireEvent.click(selected.getByRole('button', { name: 'Focus room' }));
    expect(lastScene!.frame?.key).toBeGreaterThan(before);
    act(() => lastScene!.handlers.onSelect(undefined));
    expect(lastScene!.roomOutline).toBeUndefined();
    expect(screen.queryByRole('button', { name: 'Living room: details' })).toBeNull();
    act(() => lastScene!.pieces!.onSelectRoom!([500, room.y, 500]));
    expect(lastScene!.roomOutline).toBeUndefined();
  });

  it('switches the lights of the selected room off and on, each room on its own', async () => {
    await openAt('?hints=off');
    const floors = buildHome(mockHome).roomFloors;
    const living = floors.find((r) => r.name === 'Living room')!;
    const other = floors.find((r) => r.levelId === living.levelId && r.roomId !== living.roomId)!;
    const pick = (room: typeof living) =>
      act(() => lastScene!.pieces!.onSelectRoom!([room.labelAt[0], room.y, room.labelAt[2]]));
    const lights = () =>
      within(panel().getByLabelText('Selected room')).getByRole('switch', { name: 'Lights' });

    expect(lastScene!.lightsOff?.size).toBe(0);
    pick(living);
    fireEvent.click(screen.getByRole('button', { name: 'Living room: details' }));
    expect(lights()).toBeChecked();
    fireEvent.click(lights());
    expect(lights()).not.toBeChecked();
    expect([...lastScene!.lightsOff!]).toEqual([living.roomId]);

    pick(other);
    expect(lights()).toBeChecked();
    pick(living);
    expect(lights()).not.toBeChecked();
    expect(lastScene!.roomOutline?.outline).toEqual(living.outline);

    const before = lastScene!.frame?.key ?? 0;
    fireEvent.click(
      within(panel().getByLabelText('Selected room')).getByRole('button', { name: 'Focus room' }),
    );
    expect(lastScene!.frame?.key).toBeGreaterThan(before);
    expect(lights()).not.toBeChecked();

    fireEvent.click(lights());
    expect(lights()).toBeChecked();
    expect(lastScene!.lightsOff?.size).toBe(0);
  });

  it('picks no room in Edit, where a click on the floor deselects as before', async () => {
    enterEditMode();
    await openAt('?hints=off');
    expect(lastScene!.pieces?.onSelectRoom).toBeUndefined();
  });

  it('says which spaces a door links', async () => {
    await openAt('?hints=off');
    act(() => lastScene!.pieces!.onSelectPiece('souterrain-living-door'));
    fireEvent.click(screen.getByRole('button', { name: /: details$/ }));
    expect(
      within(panel().getByLabelText('Selected piece')).getByText(/^Between /),
    ).toHaveTextContent('Living room');
  });
});

describe('focus helpers', () => {
  const scene = buildHome(mockHome);
  it('looks at exterior pieces from outside and interior ones from above', () => {
    const pieces = scenePieces(scene);
    expect(pieces.get(WINDOW)).toMatchObject({
      kind: 'opening',
      exterior: true,
      levelId: LevelId.parse('souterrain'),
    });
    expect(pieces.get('souterrain-living-door')?.exterior).toBe(false);
    const inside = frameFor(scene, pieces.get('souterrain-living-door')!);
    expect(inside.from[1]).toBeCloseTo(Math.sin((60 * Math.PI) / 180));
    expect(Math.hypot(...inside.from)).toBeCloseTo(1);
  });
  it('links a use to its piece page', () => {
    expect(piecePageHref('door.interior', 'home', 'x y')).toBe(
      '/catalog/openings/door.interior?home=home#use=x%20y',
    );
  });
});

it.each(['desktop', 'portrait'] as const)(
  'opens Chili’s inspector on %s and keeps destination selection until dismissal',
  async (layout) => {
    stubScreen(layout);
    const chili: HomeActor = {
      id: 'chili',
      name: 'Chili',
      model: 'cat.chili',
      rest: {
        levelId: LevelId.parse('souterrain'),
        at: { x: { value: 2, source: 'mock' }, z: { value: -3, source: 'mock' } },
        yaw: { value: 90, source: 'mock' },
        state: 'sit',
      },
    };
    await openAt('?focus=' + WINDOW, { models: { 'mock-home': { ...mockHome, actors: [chili] } } });
    act(() => {
      actorStore.setActors([actorOf(chili)]);
      actorStore.select('chili');
    });
    if (layout === 'portrait') {
      const bar = within(await screen.findByRole('toolbar', { name: 'Chili: piece' }));
      expect(bar.getByRole('link', { name: /Open piece page/ })).toHaveAttribute(
        'href',
        '/catalog/pets/cat.chili?home=mock-home',
      );
      fireEvent.click(bar.getByRole('button', { name: 'Chili: details' }));
    }
    const pet = within(await screen.findByRole('region', { name: 'Selected pet' }));
    expect(actorStore.selected()).toBe('chili');
    expect(pet.getByRole('link', { name: /Open piece page/ })).toHaveAttribute(
      'href',
      '/catalog/pets/cat.chili?home=mock-home',
    );
    expect(screen.queryByLabelText('Selected piece')).toBeNull();
    fireEvent.click(
      layout === 'portrait'
        ? screen.getByRole('button', { name: 'Close the panel' })
        : pet.getByRole('button', { name: 'Close inspector' }),
    );
    expect(actorStore.selected()).toBeUndefined();
    expect(screen.queryByRole('region', { name: 'Selected pet' })).toBeNull();
  },
);
