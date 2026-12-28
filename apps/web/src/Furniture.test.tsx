import { brandTypeId, LevelId, pointInPolygon, RoomId, typeId } from '@my-home/shared';
import { catalogListing } from '@my-home/shared/catalog-listing';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { openLevelPicker } from './test/screen';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import './home-viewer/home-viewer';
import { buildHome } from './builder/buildHome';
import { setViewCentre } from './placements/viewCentre';
import type { SceneProps } from './scene/Scene';
import { fakeApi } from './test/fakeApi';
import { fakeTime } from './test/time';
import { enterEditMode } from './test/editMode';
import { mockHome, testPlacement } from './test/fixtures';
import { nth } from './test/nth';

fakeTime();

let lastScene: SceneProps | undefined;
vi.mock('./scene/Scene', () => ({
  Scene: (props: SceneProps) => {
    lastScene = props;
    return <div data-testid="scene" />;
  },
}));

vi.mock('./layout-review/LayoutScene', () => ({ LayoutScene: () => null }));

const furniture = () => lastScene?.furniture ?? [];
const panel = () => within(screen.getByRole('region', { name: 'Furniture' }));
const status = () =>
  panel()
    .getAllByRole('status')
    .find((node) => node.classList.contains('save-status'))?.textContent;
const waitSaved = () =>
  vi.waitFor(() => expect(status()).toBe('All changes saved'), { timeout: 3000 });
async function review() {
  fireEvent.click(screen.getByRole('button', { name: 'Review changes' }));
  const accept = await screen.findByRole('button', { name: 'Accept changes' });
  await vi.waitFor(() => expect(accept).toBeEnabled());
  return accept;
}
async function save() {
  fireEvent.click(await review());
  await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  await waitSaved();
}
const key = (k: string, mods: Partial<KeyboardEventInit> = {}) =>
  fireEvent.keyDown(window, { key: k, ...mods });

async function renderApp() {
  enterEditMode();
  render(<App />);
  await screen.findByTestId('scene');
  openFurniture();
  await vi.waitFor(() => expect(status()).not.toBe('Loading furniture…'));
}

const showSouterrain = () => {
  fireEvent.click(openLevelPicker().getByLabelText('Souterrain'));
  fireEvent.click(screen.getByRole('button', { name: /^Level: / }));
};

const scene = (...steps: ((h: SceneProps['handlers']) => void)[]) => {
  for (const step of steps) act(() => step(lastScene!.handlers));
};

const openFurniture = () => {
  fireEvent.click(screen.getByRole('button', { name: 'Tools' }));
  fireEvent.click(screen.getByRole('button', { name: 'Furniture controls' }));
};

const picker = async () => {
  if (!screen.queryByRole('region', { name: 'Add furniture' }))
    fireEvent.click(screen.getByRole('button', { name: 'Add furniture' }));
  return within(await screen.findByRole('region', { name: 'Add furniture' }));
};

const place = async (name: RegExp) => {
  fireEvent.click((await picker()).getByRole('button', { name }));
  expect(screen.queryByRole('region', { name: 'Add furniture' })).toBeNull();
  openFurniture();
};

describe('furniture editor', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    localStorage.clear();
    lastScene = undefined;
  });

  it('has one set of furniture per home: no layout manager, the catalogue from the registry', async () => {
    fakeApi();
    await renderApp();
    expect(panel().queryByRole('group', { name: 'Layout' })).toBeNull();
    expect(panel().queryByLabelText('Layout')).toBeNull();
    expect(panel().queryByLabelText('Name')).toBeNull();
    for (const name of ['New', 'Import…', 'Export'])
      expect(panel().queryByRole('button', { name })).toBeNull();
    expect(panel().queryByLabelText('Import layout file')).toBeNull();
    expect(status()).toBe('All changes saved');
    for (const group of ['Bed room', 'Dining', 'Living room', 'Work room'])
      expect((await picker()).getByRole('group', { name: group })).toBeInTheDocument();
    expect(
      (await picker()).getAllByRole('button', { name: /Bed|Sofa|Round table|Chair|Wardrobe|Desk/ }),
    ).toHaveLength(6);
  });

  it('deletes the selected item with Delete or Backspace, but Backspace in a field is the field’s', async () => {
    fakeApi();
    await renderApp();
    showSouterrain();
    await place(/Chair/);
    expect(furniture()).toHaveLength(1);
    const field = document.body.appendChild(document.createElement('input'));
    expect(fireEvent.keyDown(field, { key: 'Backspace' })).toBe(true);
    expect(furniture()).toHaveLength(1);
    field.remove();
    expect(fireEvent.keyDown(window, { key: 'Backspace' })).toBe(false);
    expect(furniture()).toHaveLength(0);
    key('z', { ctrlKey: true });
    expect(furniture()).toHaveLength(1);
    const id = furniture()[0]!.id;
    scene((h) => h.onSelect(id));
    key('Delete');
    expect(furniture()).toHaveLength(0);
  });

  it('shows where an added piece went: selected, framed, in the room in view', async () => {
    fakeApi();
    await renderApp();
    showSouterrain();
    const room = buildHome(mockHome).roomFloors.find((r) => r.roomId === 'souterrain-bedroom');
    if (!room) throw new Error('no bedroom');
    setViewCentre([room.labelAt[0], room.y, room.labelAt[2]]);
    expect((await picker()).getByLabelText<HTMLSelectElement>('Room').value).toBe(room.roomId);
    const before = lastScene?.frame?.key ?? 0;
    await place(/Chair/);
    setViewCentre(undefined);

    const [chair] = furniture();
    expect(chair).toMatchObject({ selected: true });
    const frame = lastScene?.frame;
    if (!chair || !frame) throw new Error('nothing placed or framed');
    expect(frame.key).toBeGreaterThan(before);
    expect([frame.center[0], frame.center[2]]).toEqual([chair.position[0], chair.position[2]]);
    expect(pointInPolygon([frame.center[0], frame.center[2]], room.outline)).toBe(true);
    expect(frame.radius).toBeGreaterThan(0);
    expect(frame.from[1]).toBeGreaterThan(0.8);
    expect(document.querySelector('.viewer-main')?.lastElementChild?.className).toBe(
      'actor-outlet',
    );
  });

  it('places furniture in the chosen room, saves it as a placement and links its piece page', async () => {
    const api = fakeApi();
    await renderApp();
    showSouterrain();
    fireEvent.change((await picker()).getByLabelText('Room'), {
      target: { value: 'souterrain-bedroom' },
    });
    await place(/Bed/);

    expect(furniture()).toHaveLength(1);
    expect(furniture()[0]).toMatchObject({ selected: true, colliding: false });
    await save();
    expect([...api.placements.values()]).toEqual([
      expect.objectContaining({
        id: 'souterrain-bed-1',
        typeId: typeId('furniture.bed'),
        levelId: LevelId.parse('souterrain'),
        roomId: RoomId.parse('souterrain-bedroom'),
        version: 1,
      }),
    ]);
    expect(furniture()[0]!.id).toBe('souterrain-bed-1');
    const selected = panel().getByLabelText('Selected item');
    expect(selected).toHaveTextContent('Bedroom · Bed (Bed) in Bedroom');
    expect(within(selected).getByRole('link', { name: /Open piece page/ })).toHaveAttribute(
      'href',
      '/catalog/furniture/furniture.bed?home=mock-home#use=souterrain-bed-1',
    );
  });

  it('hangs a wall cabinet on a wall and a downlight at the ceiling; sets the height, undoes it', async () => {
    const api = fakeApi();
    await renderApp();
    showSouterrain();
    fireEvent.change((await picker()).getByLabelText('Room'), {
      target: { value: 'souterrain-kitchen' },
    });
    await place(/Wall cabinet/);
    expect(lastScene?.frame?.center[1]).toBeGreaterThan(furniture()[0]?.position[1] ?? Infinity);
    await save();
    const [cabinet] = [...api.placements.values()];
    expect(cabinet).toMatchObject({
      typeId: typeId('kitchen.wall-cabinet'),
      mounting: 'wall',
      elevation: 1.33,
    });
    const height = panel().getByLabelText('Height above the floor in cm');
    expect(height).toHaveValue(133);
    expect(panel().getByLabelText('Mounting')).toHaveValue('wall');

    fireEvent.change(height, { target: { value: '150' } });
    fireEvent.keyDown(height, { key: 'Enter' });
    expect(status()).toBe('Draft: review to save');
    expect(api.placements.get(cabinet!.id)).toMatchObject({ elevation: 1.33 });
    key('z', { ctrlKey: true });
    await waitSaved();
    expect(api.placements.get(cabinet!.id)).toMatchObject({ elevation: 1.33 });

    await place(/Downlight/);
    await save();
    const light = [...api.placements.values()].find((p) => p.typeId === 'fixture.downlight')!;
    expect(light).toMatchObject({ mounting: 'ceiling', elevation: 0 });
    expect(panel().queryByLabelText('Height above the floor in cm')).toBeNull();
    expect(panel().getByText('Hangs at the ceiling, 250 cm above the floor.')).toBeInTheDocument();
    const [c, l] = furniture();
    expect(l!.position[1] - c!.position[1]).toBeCloseTo(2.5 - 1.33);
  });

  it('changes a piece’s colour in the panel: shown in the scene, a draft until Accept saves it', async () => {
    const api = fakeApi({ placements: [testPlacement()] });
    await renderApp();
    scene((h) => h.onSelect('souterrain-bed-1'));
    const label = catalogListing.get('furniture.bed')?.params.color?.label ?? 'missing label';
    const params = within(await panel().findByRole('region', { name: 'Parameters' }));
    const hex = params.getByRole('textbox', { name: `${label}, hex` });
    expect(params.getAllByText('Type default').length).toBeGreaterThan(0);
    const shown = JSON.stringify(furniture()[0]?.parts);
    fireEvent.change(hex, { target: { value: '#112233' } });
    expect(JSON.stringify(furniture()[0]?.parts)).not.toBe(shown);
    expect(status()).toBe('Draft: review to save');
    expect(api.placements.get('souterrain-bed-1')?.params).toEqual({});
    expect(params.getByText('Overridden')).toBeInTheDocument();
    const accept = await review();
    fireEvent.click(accept);
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitSaved();
    expect(api.placements.get('souterrain-bed-1')?.params).toEqual({ color: '#112233' });
    fireEvent.click(
      params.getByRole('button', { name: `Reset ${label.toLowerCase()} to type default` }),
    );
    expect(status()).toBe('Draft: review to save');
    key('z', { ctrlKey: true });
    await waitSaved();
  });

  it('offers a piece’s parameters only in Edit', async () => {
    fakeApi({ placements: [testPlacement()] });
    await renderApp();
    scene((h) => h.onSelect('souterrain-bed-1'));
    await panel().findByRole('region', { name: 'Parameters' });
    fireEvent.click(screen.getByRole('switch', { name: 'Edit' }));
    await vi.waitFor(() =>
      expect(panel().queryByRole('region', { name: 'Parameters' })).toBeNull(),
    );
  });

  it('stages move, rotate, duplicate, delete, undo and redo before saving one batch', async () => {
    const api = fakeApi();
    await renderApp();
    showSouterrain();
    fireEvent.change((await picker()).getByLabelText('Room'), {
      target: { value: 'souterrain-living-room' },
    });
    await place(/Chair/);
    const id = furniture()[0]!.id;
    const start = furniture()[0]!.position;
    scene(
      (h) => h.onMoveStart(id),
      (h) => h.onMove(id, [-3.03, -2.02]),
      (h) => h.onMove(id, [-3.51, -2.49]),
      (h) => h.onDragEnd(),
    );
    expect(furniture()[0]!.position).toEqual([-3.5, -1.2, -2.5]);
    key('r');
    expect(furniture()[0]!.rotationY).toBeCloseTo(Math.PI / 2);
    expect(fireEvent.keyDown(window, { key: 'd', ctrlKey: true })).toBe(true);
    key('D', { shiftKey: true });
    expect(furniture()).toHaveLength(2);
    key('Delete');
    expect(furniture()).toHaveLength(1);
    expect(api.placements.size).toBe(0);
    for (let i = 0; i < 4; i++) key('z', { ctrlKey: true });
    expect(furniture()[0]!.position).toEqual(start);
    expect(furniture()[0]!.rotationY).toBe(0);
    key('z', { ctrlKey: true });
    expect(furniture()).toHaveLength(0);
    expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled();

    key('Z', { ctrlKey: true, shiftKey: true });
    key('y', { ctrlKey: true });
    expect(furniture()[0]!.position).toEqual([-3.5, -1.2, -2.5]);
    await save();
    expect(api.calls('PUT', /layout\/proposals/)).toHaveLength(1);
    expect(api.calls('POST', /decision$/)).toHaveLength(1);
    expect([...api.placements.values()]).toMatchObject([
      { position: { x: -3.5, z: -2.5 }, version: 1 },
    ]);
  });

  it('rotates with the handle in steps or freely, and refuses a move into another piece', async () => {
    fakeApi();
    await renderApp();
    showSouterrain();
    await place(/Sofa/);
    const id = furniture()[0]!.id;
    const [x, , z] = furniture()[0]!.position;
    const drag = (to: [number, number]) =>
      scene(
        (h) => h.onRotateStart(id),
        (h) => h.onRotate(id, [x + 1, z], to),
        (h) => h.onDragEnd(),
      );

    drag([x + 1, z - 0.8]);
    expect(furniture()[0]!.rotationY).toBe(0);
    fireEvent.change(panel().getByLabelText('Rotation step'), { target: { value: '0' } });
    drag([x + 1, z - 0.8]);
    expect(furniture()[0]!.rotationY).toBeCloseTo(Math.atan2(0.8, 1));

    await place(/Sofa/);
    const second = furniture()[1]!.id;
    const stood = furniture()[1]!.position;
    scene(
      (h) => h.onMoveStart(second),
      (h) => h.onMove(second, [x, z]),
      (h) => h.onDragEnd(),
    );
    expect(furniture()[1]!.position).toEqual(stood);
    expect(furniture().some((f) => f.colliding)).toBe(false);
  });

  it('highlights pieces that overlap when they were written past the editor', async () => {
    fakeApi({
      placements: [
        testPlacement(),
        testPlacement({
          id: 'souterrain-bed-2',
          name: 'Bedroom · Bed 2',
          position: { x: -2.8, z: 2.5 },
        }),
      ],
    });
    await renderApp();
    showSouterrain();
    scene((h) => h.onSelect('souterrain-bed-2'));
    expect(furniture().every((f) => f.colliding)).toBe(true);
    expect(panel().getByLabelText('Selected item')).toHaveTextContent(/Overlaps bedroom · bed/);
  });

  it('replays changes this browser had not saved after a reload', async () => {
    const api = fakeApi({ placements: [testPlacement()] });
    localStorage.setItem(
      'my-home:placement-ops:mock-home',
      JSON.stringify({
        v: 1,
        build: 'dev',
        kept: [],
        ops: [
          {
            op: 'update',
            id: 'souterrain-bed-1',
            baseVersion: 1,
            item: {
              id: 'souterrain-bed-1',
              typeId: typeId('furniture.bed'),
              name: 'Bedroom · Bed',
              levelId: LevelId.parse('souterrain'),
              position: { x: -3.2, z: 2.5 },
              rotationY: 0,
              params: {},
            },
          },
        ],
      }),
    );
    await renderApp();
    expect(furniture()[0]!.position).toEqual([-3.2, -1.2, 2.5]);
    await waitSaved();
    expect(api.placements.get('souterrain-bed-1')).toMatchObject({
      position: { x: -3.2, z: 2.5 },
      version: 2,
    });
    expect(panel().queryByText('Restored unsaved changes from this browser.')).toBeNull();
    expect(localStorage.getItem('my-home:placement-ops:mock-home')).toBeNull();
  });

  it('shows a kept change that no longer parses instead of replaying it, until dismissed', async () => {
    const api = fakeApi({ placements: [testPlacement()] });
    localStorage.setItem(
      'my-home:placement-ops:mock-home',
      JSON.stringify({
        v: 1,
        build: 'older-build',
        kept: [],
        ops: [
          {
            op: 'update',
            id: 'souterrain-bed-1',
            baseVersion: 1,
            item: {
              id: 'souterrain-bed-1',
              typeId: typeId('furniture.bed'),
              name: 'Bedroom · Bed',
              position: { x: -3.2, z: 2.5 },
              rotationY: 0,
              params: {},
            },
          },
        ],
      }),
    );
    await renderApp();
    const alert = await panel().findByRole('alert', { name: 'Changes not replayed' });
    expect(alert).toHaveTextContent('update of Bedroom · Bed, page older-b');
    expect(nth(furniture(), 0).position).toEqual([-3, -1.2, 2.5]);
    expect(api.placements.get('souterrain-bed-1')).toMatchObject({ version: 1 });
    expect(localStorage.getItem('my-home:placement-ops:mock-home')).toContain('older-build');
    fireEvent.click(within(alert).getByRole('button', { name: 'Discard' }));
    expect(panel().queryByRole('alert', { name: 'Changes not replayed' })).toBeNull();
    expect(localStorage.getItem('my-home:placement-ops:mock-home')).toBeNull();
  });

  it('preserves the draft when the decision request fails and saves on retry', async () => {
    const api = fakeApi({ placements: [testPlacement()] });
    await renderApp();
    scene((h) => h.onSelect('souterrain-bed-1'));
    key('r');
    const accept = await review();
    const real = api.fetch.getMockImplementation()!;
    api.fetch.mockImplementation((url, init) =>
      url.endsWith('/decision') ? Promise.reject(new TypeError('offline')) : real(url, init),
    );
    fireEvent.click(accept);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The layout change did not go through. The server could not be reached.',
    );
    expect(screen.queryByRole('button', { name: 'Refresh saved layout' })).toBeNull();
    expect(api.placements.get('souterrain-bed-1')?.rotationY).toBe(0);
    expect(furniture()[0]!.rotationY).toBeCloseTo(Math.PI / 2);
    api.fetch.mockImplementation(real);
    fireEvent.click(accept);
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(api.placements.get('souterrain-bed-1')?.rotationY).toBeCloseTo(Math.PI / 2);
  });

  it('reviews with Accept, Reject and a ✕ back to editing, the draft kept', async () => {
    fakeApi({ placements: [testPlacement()] });
    await renderApp();
    scene((h) => h.onSelect('souterrain-bed-1'));
    key('r');
    await review();
    const dialog = within(screen.getByRole('dialog', { name: 'Review changes' }));
    const decisions = dialog
      .getAllByRole('button')
      .map((b) => b.getAttribute('label') ?? b.textContent?.trim())
      .filter((name) => /Accept|Reject|Close|Continue|Refresh/.test(name ?? ''));
    expect(decisions).toEqual([
      'Close the review, back to editing',
      'Accept changes',
      'Reject changes',
    ]);
    fireEvent.click(dialog.getByRole('button', { name: 'Close the review, back to editing' }));
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(furniture()[0]?.rotationY).toBeCloseTo(Math.PI / 2);
    expect(screen.getByRole('button', { name: 'Review changes' })).toBeInTheDocument();
  });

  it('returns from a review opened in the layout editor to the layout editor', async () => {
    fakeApi({ placements: [testPlacement()] });
    await renderApp();
    scene((h) => h.onSelect('souterrain-bed-1'));
    key('r');
    fireEvent.click(screen.getByRole('button', { name: 'Edit layout' }));
    await screen.findByRole('heading', { name: 'Edit layout' });
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Review changes' }),
    );
    await screen.findByRole('heading', { name: 'Review changes' });
    fireEvent.click(screen.getByRole('button', { name: 'Close the review, back to editing' }));
    await screen.findByRole('heading', { name: 'Edit layout' });
  });

  it('refreshes a stale comparison with the draft still pending', async () => {
    const api = fakeApi({ placements: [testPlacement()] });
    await renderApp();
    api.touch('souterrain-bed-1', { rotationY: Math.PI });
    scene((h) => h.onSelect('souterrain-bed-1'));
    key('r');
    fireEvent.click(await review());
    expect(await screen.findByRole('alert')).toHaveTextContent(/changed somewhere else/);
    expect(screen.getByText(/stale/)).not.toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Refresh saved layout' }));
    await screen.findByRole('heading', { name: 'Edit layout' });
    expect(furniture()[0]!.rotationY).toBeCloseTo(Math.PI / 2);
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Review changes' }),
    );
    const accept = await screen.findByRole('button', { name: 'Accept changes' });
    await vi.waitFor(() => expect(accept).toBeEnabled());
    fireEvent.click(accept);
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(api.placements.get('souterrain-bed-1')).toMatchObject({
      rotationY: Math.PI / 2,
      version: 3,
    });
  });

  it('keeps and flags items whose type, level or room is gone, or whose params are ignored', async () => {
    const api = fakeApi({
      placements: [
        testPlacement({
          id: 'gone-level',
          levelId: LevelId.parse('second-floor'),
          position: { x: 0, z: 0 },
        }),
        testPlacement({ id: 'gone-room', roomId: RoomId.parse('old-bedroom') }),
        testPlacement({
          id: 'gone-type',
          typeId: brandTypeId('furniture.piano'),
          position: { x: 3, z: -2 },
        }),
        testPlacement({ id: 'odd-params', params: { width: 9 }, position: { x: -1.5, z: 1.5 } }),
      ],
    });
    await renderApp();
    const flagged = within(panel().getByRole('group', { name: 'Needs attention' }));
    expect(flagged.getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      expect.stringContaining('level "second-floor" is not in the home model'),
      expect.stringContaining('room "old-bedroom" is not in the home model'),
      expect.stringContaining('type "furniture.piano" is not in the catalogue'),
      expect.stringContaining('ignored: width'),
    ]);
    expect(furniture().map((f) => f.id)).toEqual(['gone-room', 'gone-type', 'odd-params']);

    showSouterrain();
    fireEvent.click(flagged.getByRole('button', { name: 'Move to Souterrain' }));
    expect(furniture().map((f) => f.id)).toContain('gone-level');
    await save();
    expect(api.placements.get('gone-level')).toMatchObject({
      levelId: LevelId.parse('souterrain'),
      version: 2,
    });
  });
});
