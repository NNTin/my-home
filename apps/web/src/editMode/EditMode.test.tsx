import { answer, asked } from '../test/ask';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { brandTypeId, ListPlacementsResponse } from '@my-home/shared';
import { LayoutProposal } from '@my-home/shared/layout';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import '../home-viewer/home-viewer';
import { openingSegment, roomEdges } from '../layout-review/dragGeometry';
import { middle, planProjection, roomHandle } from '../layout-review/layoutPlan';
import type { SceneProps } from '../scene/Scene';
import { fakeApi } from '../test/fakeApi';
import { mockHome, testPlacement } from '../test/fixtures';
import { stubScreen } from '../test/screen';
import { isEditMode } from './editMode';

let lastScene: SceneProps | undefined;
vi.mock('../scene/Scene', () => ({
  Scene: (props: SceneProps) => {
    lastScene = props;
    return <div data-testid="scene" />;
  },
}));

vi.mock('../layout-review/LayoutScene', () => ({
  LayoutScene: ({
    label,
    model,
    items,
  }: Parameters<typeof import('../layout-review/LayoutScene').LayoutScene>[0]) => (
    <section
      aria-label={label}
      data-items={items
        .map(({ id, position }) => `${id}@${position.x},${position.z}`)
        .sort()
        .join(' ')}
      data-hall-wall={
        model.walls.find(({ id }) => id === 'souterrain-wall-hall-west')?.start.x.value
      }
      data-bedroom-window={
        model.openings.find(({ id }) => id === 'souterrain-bedroom-window')?.width.value
      }
    >
      {model.openings[0]?.offset.value}
    </section>
  ),
}));

const furniture = () => lastScene?.furniture ?? [];
const panel = () => within(screen.getByRole('region', { name: 'Furniture' }));
const toggle = () => screen.getByRole('switch', { name: 'Edit' });
const badge = () => screen.queryByRole('status', { name: 'Edit mode' });
const key = (k: string, mods: Partial<KeyboardEventInit> = {}) =>
  fireEvent.keyDown(window, { key: k, ...mods });

const bed = testPlacement({ id: 'bed-1', name: 'Bed' });
const chair = testPlacement({
  id: 'chair-1',
  name: 'Chair',
  typeId: brandTypeId('furniture.chair'),
  position: { x: 1, z: 1 },
});

async function open(mode?: Parameters<typeof stubScreen>[0]) {
  if (mode) stubScreen(mode);
  const api = fakeApi({ placements: [bed] });
  render(<App />);
  await screen.findByTestId('scene');
  await vi.waitFor(() => expect(furniture()).toHaveLength(1));
  return api;
}

const writes = (api: ReturnType<typeof fakeApi>) =>
  api.fetch.mock.calls.filter(([, init]) => (init?.method ?? 'GET') !== 'GET');

const drag = (to: [number, number]) => {
  const h = () => lastScene!.handlers;
  act(() => h().onMoveStart('bed-1'));
  act(() => h().onMove('bed-1', to));
  act(() => h().onDragEnd());
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
  lastScene = undefined;
  window.history.replaceState(null, '', '/');
});

describe('edit mode on a desktop', () => {
  it('starts in view mode: nothing moves, nothing is offered to change', async () => {
    const api = await open();
    expect(isEditMode()).toBe(false);
    expect(toggle()).not.toBeChecked();
    expect(badge()).not.toBeInTheDocument();
    expect(lastScene?.editable).toBe(false);

    const before = furniture()[0]!.position;
    drag([1, 1]);
    act(() => lastScene!.handlers.onRotateStart('bed-1'));
    act(() => lastScene!.handlers.onRotate('bed-1', [0, 0], [1, 0]));
    act(() => lastScene!.handlers.onDragEnd());
    expect(furniture()[0]!.position).toEqual(before);
    expect(furniture()[0]!.rotationY).toBe(bed.rotationY);

    act(() => lastScene!.handlers.onSelect('bed-1'));
    key('r');
    key('d', { ctrlKey: true });
    key('Delete');
    key('z', { ctrlKey: true });
    expect(furniture()).toHaveLength(1);
    expect(furniture()[0]!.rotationY).toBe(bed.rotationY);

    fireEvent.click(screen.getByRole('button', { name: /: details$/ }));
    expect(screen.queryByRole('button', { name: 'Add furniture' })).not.toBeInTheDocument();
    expect(panel().queryByRole('group', { name: 'Bed room' })).not.toBeInTheDocument();
    for (const name of [/^Undo$/, /^Redo$/, /Rotate/, /^Duplicate$/, /^Delete$/])
      expect(panel().queryByRole('button', { name })).not.toBeInTheDocument();
    expect(panel().queryByLabelText('Height above the floor in cm')).not.toBeInTheDocument();
    expect(writes(api)).toEqual([]);
  });

  it('still selects an item to inspect it: name, type, piece page link', async () => {
    await open();
    act(() => lastScene!.handlers.onSelect('bed-1'));
    expect(furniture()[0]!.selected).toBe(true);
    expect(screen.queryByRole('region', { name: 'Furniture' })).toBeNull();
    const label = screen.getByRole('button', { name: /: details$/ });
    fireEvent.click(label);
    expect(label).toHaveAttribute('aria-pressed', 'true');
    const selection = within(panel().getByLabelText('Selected item'));
    expect(panel().getByRole('heading', { name: 'Bed' })).toBeInTheDocument();
    expect(selection.getByRole('link', { name: /Open piece page: Bed/ })).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('region', { name: 'Furniture' })).toBeNull();
    act(() => lastScene!.handlers.onSelect(undefined));
    expect(furniture()[0]!.selected).toBe(false);
    expect(screen.queryByRole('button', { name: /: details$/ })).toBeNull();
  });

  it('works after "Edit", says so, and stops again after "Done"', async () => {
    const api = await open();
    fireEvent.click(toggle());
    expect(isEditMode()).toBe(true);
    expect(toggle()).toBeChecked();
    expect(badge()).toHaveTextContent('Edit mode');
    expect(lastScene?.editable).toBe(true);
    expect(screen.queryByRole('region', { name: 'Furniture' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Add furniture' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Redo' })).toBeDisabled();
    const add = screen.getByRole('button', { name: 'Add furniture' });
    fireEvent.click(add);
    const picker = await screen.findByRole('region', { name: 'Add furniture' });
    expect(within(picker).getByRole('group', { name: 'Bed room' })).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(picker).not.toBeInTheDocument();
    expect(add).toHaveFocus();

    drag([-2, -2]);
    expect(furniture()[0]!.position[0]).toBeCloseTo(-2, 0);
    expect(writes(api)).toEqual([]);
    act(() => lastScene!.handlers.onSelect('bed-1'));
    key('r');
    expect(furniture()[0]!.rotationY).not.toBe(bed.rotationY);

    fireEvent.click(toggle());
    expect(isEditMode()).toBe(true);
    await screen.findByRole('region', { name: 'Before' });
    expect(screen.getByRole('region', { name: 'After' })).toBeVisible();
    const reject = screen.getByRole('button', { name: 'Reject changes' });
    await vi.waitFor(() => expect(reject).toBeEnabled());
    fireEvent.click(reject);
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(furniture()[0]?.rotationY).toBe(bed.rotationY);
    fireEvent.click(toggle());
    expect(isEditMode()).toBe(false);
    expect(badge()).not.toBeInTheDocument();
    expect(lastScene?.editable).toBe(false);
    const after = furniture()[0]!;
    drag([3, 3]);
    key('Delete');
    expect(furniture()).toHaveLength(1);
    expect(furniture()[0]!.position).toEqual(after.position);
    expect(furniture()[0]!.rotationY).toBe(after.rotationY);
    expect(screen.queryByRole('button', { name: 'Add furniture' })).not.toBeInTheDocument();
  });

  it('compares a geometry draft with the saved model, then explicitly accepts it', async () => {
    const api = await open();
    fireEvent.click(toggle());
    fireEvent.click(screen.getByRole('button', { name: 'Edit layout' }));
    const first = mockHome.openings[0];
    if (!first) throw new Error('Expected a test opening');
    fireEvent.change(await screen.findByLabelText('Feature'), {
      target: { value: `openings:${first.id}` },
    });
    const offset = screen.getByLabelText('Offset from wall start (m)');
    fireEvent.input(offset, { target: { value: '1.7' } });
    expect(screen.getByRole('region', { name: 'Draft' })).toHaveTextContent('1.7');
    expect(writes(api)).toEqual([]);
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Review changes' }),
    );
    expect(screen.getByRole('region', { name: 'Before' })).toHaveTextContent(
      String(first.offset.value),
    );
    expect(screen.getByRole('region', { name: 'After' })).toHaveTextContent('1.7');
    const saveToApp = screen.getByRole('checkbox', {
      name: 'Save layout revisions in the app for this home',
    });
    expect(screen.getByRole('button', { name: 'Accept changes' })).toBeDisabled();
    await vi.waitFor(() => expect(saveToApp).toBeEnabled());
    fireEvent.click(saveToApp);
    const accept = screen.getByRole('button', { name: 'Accept changes' });
    await vi.waitFor(() => expect(accept).toBeEnabled());
    fireEvent.click(accept);
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(api.calls('POST', /decision$/)).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Edit layout' }));
    expect(await screen.findByRole('region', { name: 'Draft' })).toHaveTextContent('1.7');
  });

  const arProposal = (id: string) => {
    const door = mockHome.openings.find(
      ({ id: openingId }) => openingId === 'souterrain-living-door',
    );
    if (!door) throw new Error('Expected the living-room door');
    return fetch(`/api/homes/${mockHome.id}/layout/proposals/${id}`, {
      method: 'PUT',
      body: JSON.stringify({
        baseRevision: 'seed',
        version: 0,
        levelId: 'souterrain',
        operations: [
          {
            kind: 'moveOpening',
            openingId: door.id,
            toWallId: door.wallId,
            offset: 2.4,
            source: 'measured',
            note: '2 walks, 3 passes: +5.0/+4.8/+5.2 cm; controls ≤ 1.8 cm',
          },
        ],
        source: { kind: 'ar', alignment: 'verified', evidence: ['2 walks, 3 usable passes'] },
      }),
    });
  };

  it('opens an AR proposal made on the phone straight in review, with its evidence', async () => {
    window.history.replaceState(null, '', '/?layout-proposal=ar-souterrain-seed');
    const api = fakeApi({ placements: [bed] });
    await arProposal('ar-souterrain-seed');
    render(<App />);
    const evidence = await screen.findByRole('list', { name: 'AR evidence' });
    expect(evidence).toHaveTextContent('From AR walks: 2 walks, 3 usable passes');
    expect(evidence).toHaveTextContent('Opening souterrain-living-door: 2 walks, 3 passes');
    expect(screen.getByRole('region', { name: 'After' })).toBeInTheDocument();
    expect(window.location.search).not.toContain('layout-proposal');
    expect(api.calls('PUT', /proposals/)).toHaveLength(1);
  });

  const storeFurniture = (id: string) =>
    fetch(`/api/homes/${mockHome.id}/layout/proposals/${id}`, {
      method: 'PUT',
      body: JSON.stringify({
        baseRevision: 'seed',
        version: 0,
        operations: [],
        placements: [
          {
            kind: 'create',
            id: 'draft-stool',
            body: { typeId: 'furniture.chair', levelId: 'souterrain', position: { x: 2, z: -1 } },
          },
          { kind: 'update', id: 'bed-1', body: { version: 1, position: { x: -2, z: 2 } } },
          { kind: 'remove', id: 'chair-1', version: 1 },
        ],
        source: { kind: 'manual' },
      }),
    });
  const shown = (name: 'Before' | 'After') =>
    screen.getByRole('region', { name }).getAttribute('data-items');
  const savedItems = async () =>
    ListPlacementsResponse.parse(
      await (await fetch(`/api/homes/${mockHome.id}/placements`)).json(),
    ).items.map(({ id, position }) => `${id}@${position.x},${position.z}`);
  const openStoredFurniture = async () => {
    window.history.replaceState(null, '', '/?layout-proposal=furniture-only');
    const api = fakeApi({ placements: [bed, chair] });
    await storeFurniture('furniture-only');
    render(<App />);
    await vi.waitFor(() => expect(shown('After')).toBe('bed-1@-2,2 draft-stool@2,-1'));
    return api;
  };
  const decision = async (api: ReturnType<typeof fakeApi>) => {
    expect(api.calls('POST', /furniture-only\/decision$/)).toHaveLength(1);
    const url = `/api/homes/${mockHome.id}/layout/proposals/furniture-only`;
    return LayoutProposal.parse(await (await fetch(url)).json());
  };

  it('reviews a stored furniture proposal in a fresh session and commits what it showed', async () => {
    const api = await openStoredFurniture();
    expect(shown('Before')).toBe('bed-1@-3,2.5 chair-1@1,1');
    const accept = screen.getByRole('button', { name: 'Accept changes' });
    await vi.waitFor(() => expect(accept).toBeEnabled());
    expect(screen.getByRole('button', { name: 'Reject changes' })).toBeEnabled();

    fireEvent.click(toggle());
    drag([-3, 2]);
    expect(await screen.findByRole('alert')).toHaveTextContent('not part of this stored proposal');
    expect(accept).toBeDisabled();
    expect(shown('After')).toBe('bed-1@-2,2 draft-stool@2,-1');
    key('z', { ctrlKey: true });
    await vi.waitFor(() => expect(accept).toBeEnabled());

    fireEvent.click(accept);
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(api.calls('PUT', /proposals/)).toHaveLength(1);
    const accepted = await decision(api);
    if (accepted.status !== 'accepted') throw new Error('Expected an accepted proposal');
    const stool = accepted.createdPlacements['draft-stool'];
    expect((await savedItems()).sort()).toEqual(['bed-1@-2,2', `${stool}@2,-1`].sort());
    expect(
      furniture()
        .map(({ id }) => id)
        .sort(),
    ).toEqual(['bed-1', stool].sort());
  });

  it('rejects a stored furniture proposal and leaves the furniture and a local draft alone', async () => {
    const api = await openStoredFurniture();
    fireEvent.click(toggle());
    drag([-3, 2]);
    const dragged = furniture().find(({ id }) => id === 'bed-1')?.position;
    expect(dragged).not.toEqual([-3, -1.2, 2.5]);
    const reject = screen.getByRole('button', { name: 'Reject changes' });
    await vi.waitFor(() => expect(reject).toBeEnabled());
    fireEvent.click(reject);
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect((await decision(api)).status).toBe('rejected');
    expect(api.calls('PUT', /proposals/)).toHaveLength(1);
    expect((await savedItems()).sort()).toEqual(['bed-1@-3,2.5', 'chair-1@1,1']);
    expect(furniture().find(({ id }) => id === 'bed-1')?.position).toEqual(dragged);
  });

  const placementWrites = (api: ReturnType<typeof fakeApi>) =>
    writes(api).filter(([url]) => String(url).includes('/placements'));
  const stageMoves = async () => {
    const api = await open();
    fireEvent.click(toggle());
    drag([-2, -2]);
    act(() => lastScene?.handlers.onSelect('bed-1'));
    key('r');
    drag([-1, -1]);
    expect(writes(api)).toEqual([]);
    fireEvent.click(toggle());
    await screen.findByRole('region', { name: 'Before' });
    return api;
  };
  const stagedBatch = (api: ReturnType<typeof fakeApi>) => {
    const stored = api.calls('PUT', /proposals/);
    expect(stored).toHaveLength(1);
    const { placements } = JSON.parse(String(stored[0]?.[1]?.body)) as {
      placements: { kind: string; id: string; body: { position: { x: number; z: number } } }[];
    };
    return placements;
  };

  it('stages furniture moves without a per-piece write and publishes them as one batch on Accept', async () => {
    const api = await stageMoves();
    const accept = screen.getByRole('button', { name: 'Accept changes' });
    await vi.waitFor(() => expect(accept).toBeEnabled());
    expect(placementWrites(api)).toEqual([]);
    const batch = stagedBatch(api);
    expect(batch.map(({ kind, id }) => `${kind} ${id}`)).toEqual(['update bed-1']);
    expect(api.calls('POST', /decision$/)).toHaveLength(0);
    fireEvent.click(accept);
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(stagedBatch(api)).toEqual(batch);
    expect(api.calls('POST', /decision$/)).toHaveLength(1);
    expect(placementWrites(api)).toEqual([]);
    const [moved] = batch;
    if (!moved) throw new Error('the batch moved nothing');
    const { x, z } = moved.body.position;
    expect(await savedItems()).toEqual([`bed-1@${x},${z}`]);
  });

  it('rejects staged furniture moves and leaves the stored placements unchanged', async () => {
    const api = await stageMoves();
    const reject = screen.getByRole('button', { name: 'Reject changes' });
    await vi.waitFor(() => expect(reject).toBeEnabled());
    fireEvent.click(reject);
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(placementWrites(api)).toEqual([]);
    expect(await savedItems()).toEqual(['bed-1@-3,2.5']);
    expect(furniture()[0]?.rotationY).toBe(bed.rotationY);
  });

  it('keeps a local furniture draft out of a waiting proposal it opens', async () => {
    const api = await open();
    await arProposal('ar-souterrain-waiting');
    fireEvent.click(toggle());
    drag([-3, 2]);
    fireEvent.click(screen.getByRole('button', { name: 'Edit layout' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Review AR proposal (1 change)' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Accept or reject your unsaved changes before opening a stored layout proposal.',
    );
    expect(screen.queryByRole('list', { name: 'AR evidence' })).toBeNull();
    expect(api.calls('PUT', /proposals/)).toHaveLength(1);
  });

  it('offers a waiting AR proposal in the layout editor', async () => {
    const api = await open();
    await arProposal('ar-souterrain-waiting');
    fireEvent.click(toggle());
    fireEvent.click(screen.getByRole('button', { name: 'Edit layout' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Review AR proposal (1 change)' }));
    expect(await screen.findByRole('list', { name: 'AR evidence' })).toHaveTextContent(
      'controls ≤ 1.8 cm',
    );
    expect(api.calls('PUT', /proposals/)).toHaveLength(1);
  });

  it('returns an app-managed layout to the one in git after a confirmation', async () => {
    const api = await open();
    fireEvent.click(toggle());
    fireEvent.click(screen.getByRole('button', { name: 'Edit layout' }));
    expect(screen.queryByRole('button', { name: 'Return to the git layout' })).toBeNull();
    const first = mockHome.openings[0];
    if (!first) throw new Error('Expected a test opening');
    fireEvent.change(await screen.findByLabelText('Feature'), {
      target: { value: `openings:${first.id}` },
    });
    fireEvent.input(screen.getByLabelText('Offset from wall start (m)'), {
      target: { value: '1.7' },
    });
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Review changes' }),
    );
    const saveToApp = screen.getByRole('checkbox', {
      name: 'Save layout revisions in the app for this home',
    });
    await vi.waitFor(() => expect(saveToApp).toBeEnabled());
    fireEvent.click(saveToApp);
    const accept = screen.getByRole('button', { name: 'Accept changes' });
    await vi.waitFor(() => expect(accept).toBeEnabled());
    fireEvent.click(accept);
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    fireEvent.click(screen.getByRole('button', { name: 'Edit layout' }));
    const back = await screen.findByRole('button', { name: 'Return to the git layout' });
    fireEvent.click(back);
    expect(asked()).toHaveAccessibleName('Return this home to its layout in git?');
    answer('Cancel');
    expect(api.calls('DELETE', /\/layout$/)).toHaveLength(0);
    fireEvent.click(back);
    answer('Return to the git layout');
    await vi.waitFor(() => expect(api.calls('DELETE', /\/layout$/)).toHaveLength(1));
    fireEvent.click(await screen.findByRole('button', { name: 'Edit layout' }));
    expect(await screen.findByRole('region', { name: 'Draft' })).toHaveTextContent(
      String(first.offset.value),
    );
    expect(screen.queryByRole('button', { name: 'Return to the git layout' })).toBeNull();
  });

  it('drags a shared room boundary, a door and a window directly in the draft plan', async () => {
    const api = await open();
    const width = 580;
    const height = 460;
    vi.spyOn(HTMLCanvasElement.prototype, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(0, 0, width, height),
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    fireEvent.click(toggle());
    fireEvent.click(screen.getByRole('button', { name: 'Edit layout' }));
    const floor = 'souterrain';
    fireEvent.change(await screen.findByLabelText('Level'), { target: { value: floor } });
    const canvas = screen.getByLabelText('Floor plan editing surface');
    const { project } = planProjection(mockHome, floor, width, height);
    function pointer(point: [number, number]) {
      const [clientX, clientY] = project(point);
      return { button: 0, pointerId: 1, clientX, clientY };
    }
    function dragPlan(from: [number, number], by: number) {
      const to = pointer([from[0] + by, from[1]]);
      fireEvent.pointerDown(canvas, pointer(from));
      fireEvent.pointerMove(canvas, to);
      fireEvent.pointerUp(canvas, to);
    }
    const living = mockHome.rooms.find(({ id }) => id === 'souterrain-living-room');
    const door = mockHome.openings.find(({ id }) => id === 'souterrain-patio-door');
    const window = mockHome.openings.find(({ id }) => id === 'souterrain-bedroom-window');
    const roomEdge =
      living && roomEdges(living).find(({ start, end }) => start[0] === -0.5 && end[0] === -0.5);
    const doorWall = mockHome.walls.find(({ id }) => id === door?.wallId);
    const windowWall = mockHome.walls.find(({ id }) => id === window?.wallId);
    if (!roomEdge || !door || !window || !doorWall || !windowWall)
      throw new Error('Expected the test geometry');

    const selectRoom = pointer([-3, -2]);
    fireEvent.pointerDown(canvas, selectRoom);
    fireEvent.pointerUp(canvas, selectRoom);
    dragPlan(roomHandle(roomEdge), 0.3);
    const draft = screen.getByRole('region', { name: 'Draft' });
    await vi.waitFor(() => expect(draft).toHaveAttribute('data-hall-wall', '-0.2'));

    dragPlan(middle(openingSegment(doorWall, door)), 0.2);
    await vi.waitFor(() => expect(draft).toHaveTextContent('1.85'));
    const mark = openingSegment(windowWall, window);
    const selectWindow = pointer(middle(mark));
    fireEvent.pointerDown(canvas, selectWindow);
    fireEvent.pointerUp(canvas, selectWindow);
    dragPlan(mark.end, 0.3);
    await vi.waitFor(() => expect(draft).toHaveAttribute('data-bedroom-window', '1.8'));
    expect(writes(api)).toEqual([]);

    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Review changes' }),
    );
    expect(screen.getByRole('region', { name: 'Before' })).toHaveAttribute(
      'data-hall-wall',
      '-0.5',
    );
    expect(screen.getByRole('region', { name: 'After' })).toHaveAttribute('data-hall-wall', '-0.2');
  });

  it('puts an item back when edit mode ends in the middle of a drag', async () => {
    await open();
    fireEvent.click(toggle());
    const before = furniture()[0]!.position;
    act(() => lastScene!.handlers.onMoveStart('bed-1'));
    act(() => lastScene!.handlers.onMove('bed-1', [-2, -2]));
    expect(furniture()[0]!.position).not.toEqual(before);
    fireEvent.click(toggle());
    expect(furniture()[0]!.position).toEqual(before);
  });
});

describe('edit mode on a phone', () => {
  it('edits the layout one view at a time, with steppers, and reviews before and after in turn', async () => {
    await open('portrait');
    fireEvent.click(toggle());
    fireEvent.click(screen.getByRole('button', { name: 'Edit layout' }));
    await screen.findByLabelText('Floor plan editing surface');
    expect(screen.queryByRole('region', { name: 'Draft' })).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: '3D' }));
    expect(screen.getByRole('region', { name: 'Draft' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Floor plan editing surface')).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: 'Plan' }));
    const first = mockHome.openings[0];
    if (!first) throw new Error('Expected a test opening');
    fireEvent.change(screen.getByLabelText('Feature'), {
      target: { value: `openings:${first.id}` },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Offset from wall start: 1 cm more' }));
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Review changes' }),
    );
    const moved = String(Math.round((first.offset.value + 0.01) * 1000) / 1000);
    expect(await screen.findByRole('region', { name: 'After' })).toHaveTextContent(moved);
    expect(screen.queryByRole('region', { name: 'Before' })).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: 'Before' }));
    expect(screen.getByRole('region', { name: 'Before' })).toHaveTextContent(
      String(first.offset.value),
    );
    expect(screen.queryByRole('region', { name: 'After' })).toBeNull();
  });

  it('has "Edit" in the stage tools, not the top bar; a tap shows the piece, not the tools', async () => {
    await open('portrait');
    expect(lastScene?.touch).toBe(true);
    expect(lastScene?.editable).toBe(false);
    expect(toggle().closest('.stage-tools')).not.toBeNull();
    expect(toggle().closest('.stage-tools')?.firstElementChild).toHaveClass('status-chip');
    expect(
      within(screen.getByRole('toolbar', { name: 'Mode and level' })).queryByRole('switch'),
    ).toBeNull();
    expect(lastScene?.toolbar).toBeUndefined();

    act(() => lastScene!.handlers.onSelect('bed-1'));
    const view = screen.getByRole('toolbar', { name: 'Bed: piece' });
    expect(within(view).getByRole('link', { name: /Open piece page: Bed/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Rotate left' })).not.toBeInTheDocument();
    expect(lastScene?.handlers).not.toHaveProperty('onLongPress');
    const before = furniture()[0]!.position;
    drag([2, 2]);
    expect(furniture()[0]!.position).toEqual(before);
    fireEvent.click(within(view).getByRole('button', { name: 'Bed: details' }));
    expect(screen.getByRole('region', { name: 'Panels' })).toHaveClass('sheet-half');
    expect(
      within(screen.getByRole('region', { name: 'Panels' })).getByRole('heading', { name: 'Bed' }),
    ).toBeInTheDocument();
    expect(
      within(panel().getByLabelText('Selected item')).getByRole('link', {
        name: /Open piece page: Bed/,
      }),
    ).toBeInTheDocument();
  });

  it('opens compact actions on a long press and closes them when the selection goes away', async () => {
    await open('portrait');
    fireEvent.click(toggle());
    act(() => lastScene!.handlers.onLongPress!('bed-1'));

    expect(
      within(screen.getByRole('region', { name: 'Panels' })).getByRole('heading', { name: 'Bed' }),
    ).toBeInTheDocument();
    expect(panel().queryByRole('link')).not.toBeInTheDocument();
    fireEvent.click(panel().getByRole('button', { name: /^Details/ }));
    expect(panel().getByRole('link', { name: /Open piece page: Bed/ })).toBeInTheDocument();

    act(() => lastScene!.handlers.onLongPress!('bed-1'));
    fireEvent.click(panel().getByRole('button', { name: 'Delete' }));
    expect(screen.queryByRole('region', { name: 'Furniture' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Undo' })).toBeEnabled();
  });

  it('floats the tools after "Edit" and takes them away after "Done"', async () => {
    await open('portrait');
    fireEvent.click(toggle());
    expect(badge()).toBeInTheDocument();
    expect(lastScene?.editable).toBe(true);
    act(() => lastScene!.handlers.onSelect('bed-1'));
    expect(lastScene?.toolbar).toBeDefined();
    act(() => lastScene!.toolbar!.onRotate(1));
    expect(furniture()[0]!.rotationY).not.toBe(bed.rotationY);

    key('z', { ctrlKey: true });
    fireEvent.click(toggle());
    expect(lastScene?.toolbar).toBeUndefined();
    expect(lastScene?.editable).toBe(false);
  });
});
