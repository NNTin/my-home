import { answer, asked } from './test/ask';
import { LevelId, PhotoRequestId, RoomId, typeId } from '@my-home/shared';
import { lookStore } from './cameras/look';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { openLevelPicker } from './test/screen';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import './home-viewer/home-viewer';
import type { SceneProps } from './scene/Scene';
import { fakeApi } from './test/fakeApi';
import { testPhoto, testPlacement, testRequest } from './test/fixtures';

import { enterEditMode } from './test/editMode';
import { useLoadingScreenGone } from './test/shownScene';
import { loadWalkHud } from './walk/LazyWalk';

let lastScene: SceneProps | undefined;
vi.mock('./scene/Scene', () => ({
  Scene: (props: SceneProps) => {
    lastScene = props;
    useLoadingScreenGone();
    return <div data-testid="scene" />;
  },
}));

const hallway = testPhoto({ id: 'hallway', note: 'Coat rack', tags: ['wall'] });
const kitchen = testPhoto({
  id: 'kitchen',
  pose: { position: { x: 3, y: 0.4, z: -2 }, yaw: Math.PI / 2, pitch: -0.1 },
  capturedRoomId: RoomId.parse('souterrain-kitchen'),
  capturedRoomName: 'Kitchen',
  room: { id: RoomId.parse('souterrain-kitchen'), name: 'Kitchen' },
  image: { contentType: 'image/webp', width: 1200, height: 1600, byteSize: 1000 },
  requestId: 'request-done',
  takenAt: '2026-03-02T10:00:00.000Z',
});
const upstairs = testPhoto({
  id: 'upstairs',
  levelId: LevelId.parse('ground-floor'),
  pose: { position: { x: 0, y: 2.9, z: 0 }, yaw: 0, pitch: 0 },
  capturedRoomId: RoomId.parse('old-room'),
  capturedRoomName: 'Old room',
  capturedRoomStatus: 'missing',
  room: null,
  takenAt: '2026-03-03T10:00:00.000Z',
});
const garden = testPhoto({
  id: 'garden',
  levelId: null,
  capturedRoomId: null,
  capturedRoomName: null,
  capturedRoomStatus: 'none',
  room: null,
  levelInModel: false,
  takenAt: '2026-03-04T10:00:00.000Z',
});
const open = testRequest();
const done = testRequest({
  id: 'request-done',
  reason: 'Where is the radiator?',
  status: 'fulfilled',
  closedAt: '2026-03-02T10:00:00.000Z',
});

async function openGallery(options: Parameters<typeof fakeApi>[0] = {}) {
  const api = fakeApi({
    photos: [garden, upstairs, kitchen, hallway],
    requests: [open, done],
    ...options,
  });
  render(<App />);
  await screen.findByRole('button', { name: /^Level: / });
  fireEvent.click(openLevelPicker().getByRole('radio', { name: 'Roof' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Tools' }));
  fireEvent.click(await screen.findByRole('button', { name: /Photos \(4\)/ }));
  const panel = within(await screen.findByRole('region', { name: 'Photos' }));
  return { api, panel };
}
async function tools(name: RegExp, timeout = 1000) {
  fireEvent.click(await screen.findByRole('button', { name: 'Tools' }));
  return screen.findByRole('button', { name }, { timeout });
}
const markerIds = () => lastScene?.photoMarkers?.map((m) => m.id);
const thumbnails = (panel: Pick<typeof screen, 'getAllByRole'>) =>
  panel.getAllByRole('button', { pressed: false }).filter((b) => b.classList.contains('thumbnail'));

beforeAll(loadWalkHud);

describe('photo gallery', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    localStorage.clear();
    lastScene = undefined;
    window.history.replaceState(null, '', '/');
  });

  it('announces photos and open requests on the gallery button', async () => {
    fakeApi({ photos: [hallway], requests: [open, done] });
    render(<App />);
    expect(await tools(/Photos \(1\), 1 requested/)).toBeInTheDocument();
    expect(markerIds()).toEqual([]);
  });

  it('loads every page of a large collection, so old photos stay reachable', async () => {
    const many = Array.from({ length: 1200 }, (_, i) =>
      testPhoto({
        id: `photo-${i}`,
        takenAt: new Date(Date.UTC(2026, 5, 1) - i * 60_000).toISOString(),
      }),
    );
    const oldest = testPhoto({
      id: 'oldest',
      note: 'The very first photo',
      requestId: 'request-done',
      takenAt: '2025-01-01T10:00:00.000Z',
    });
    const api = fakeApi({ photos: [...many, oldest], requests: [done] });
    render(<App />);
    fireEvent.click(await tools(/Photos \(1201\)/, 5000));
    const panel = within(await screen.findByRole('region', { name: 'Photos' }));
    expect(
      api
        .calls('GET', /\/photos\?/)
        .map(([url]) => new URL(url, 'http://x').searchParams.get('offset')),
    ).toEqual(expect.arrayContaining(['0', '500', '1000']));
    expect(lastScene?.photoMarkers).toHaveLength(1201);

    fireEvent.change(panel.getByLabelText('To'), { target: { value: '2025-12-31' } });
    expect(markerIds()).toEqual(['oldest']);
    fireEvent.click(panel.getByRole('button', { name: 'Clear filters' }));
    fireEvent.click(panel.getByRole('tab', { name: /Requests/ }));
    fireEvent.click(panel.getByRole('button', { name: 'Show photos' }));
    expect(
      within(panel.getByRole('group', { name: 'Photo details' })).getByLabelText('Note'),
    ).toHaveTextContent('The very first photo');
  }, 20_000);

  it('does not count a deleted request as open', async () => {
    const deleted = {
      ...open,
      id: PhotoRequestId.parse('request-deleted'),
      deletedAt: '2026-03-05T00:00:00.000Z',
    };
    const api = fakeApi({ photos: [hallway], requests: [open] });
    api.requests.set(deleted.id, deleted);
    const original = api.fetch.getMockImplementation()!;
    api.fetch.mockImplementation(async (url, init) => {
      if (!/photo-requests\?/.test(url)) return original(url, init);
      return new Response(JSON.stringify({ items: [open, deleted] }), {
        headers: { 'content-type': 'application/json' },
      });
    });
    render(<App />);
    expect(await tools(/Photos \(1\), 1 requested/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Photos \(1\)/ }));
    expect(await screen.findByRole('tab', { name: 'Requests (1)' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Walk and take photos/ }));
    await waitFor(() => expect(lastScene!.requestGhosts!.map((g) => g.id)).toEqual(['request-1']));
    expect(screen.getByRole('button', { name: 'Requests (1)' })).toBeInTheDocument();
  });

  it('lists thumbnails and shows a camera marker with a view cone per photo', async () => {
    const { panel } = await openGallery();
    expect(thumbnails(panel)).toHaveLength(4);
    expect(panel.getByRole('img', { name: /^Kitchen,/ })).toHaveAttribute(
      'src',
      '/api/photos/kitchen/thumbnail',
    );
    expect(screen.queryByRole('region', { name: 'Furniture' })).not.toBeInTheDocument();

    expect(markerIds()).toEqual(['garden', 'upstairs', 'kitchen', 'hallway']);
    const marker = lastScene!.photoMarkers!.find((m) => m.id === 'hallway')!;
    expect(marker.position).toEqual([0.5, 0.4, 0]);
    expect(marker.corners).toHaveLength(4);
    for (const corner of marker.corners) expect(corner[2]).toBeCloseTo(-0.8);
    expect(marker.corners[1]![0] - marker.corners[0]![0]).toBeCloseTo(2 * 0.8 * Math.tan(0.6));
  });

  it('shows only markers of the levels in view, and outdoor ones always', async () => {
    await openGallery();
    const cutaway = openLevelPicker();
    fireEvent.click(cutaway.getByLabelText('Souterrain'));
    expect(markerIds()).toEqual(['garden', 'kitchen', 'hallway']);
  });

  it('filters thumbnails and markers together', async () => {
    const { panel } = await openGallery();
    fireEvent.change(panel.getByLabelText('Room'), { target: { value: 'souterrain-kitchen' } });
    expect(thumbnails(panel)).toHaveLength(1);
    expect(markerIds()).toEqual(['kitchen']);

    fireEvent.click(panel.getByRole('button', { name: 'Clear filters' }));
    fireEvent.change(panel.getByLabelText('Level'), { target: { value: 'outdoors' } });
    expect(markerIds()).toEqual(['garden']);
    fireEvent.change(panel.getByLabelText('Level'), { target: { value: '' } });
    fireEvent.change(panel.getByLabelText('Tag'), { target: { value: 'wall' } });
    expect(markerIds()).toEqual(['hallway']);
    fireEvent.change(panel.getByLabelText('Tag'), { target: { value: '' } });
    fireEvent.change(panel.getByLabelText('Request'), { target: { value: 'any' } });
    expect(markerIds()).toEqual(['kitchen']);
    fireEvent.change(panel.getByLabelText('Request'), { target: { value: '' } });
    fireEvent.change(panel.getByLabelText('From'), { target: { value: '2026-03-04' } });
    expect(markerIds()).toEqual(['garden']);
    fireEvent.change(panel.getByLabelText('To'), { target: { value: '2026-03-01' } });
    expect(panel.getByText('No photo matches the filters.')).toBeInTheDocument();
  });

  it('opens a photo with its pose, note, tags and request', async () => {
    const { panel } = await openGallery();
    fireEvent.click(panel.getByRole('img', { name: /^Kitchen,/ }));
    const detail = within(panel.getByRole('group', { name: 'Photo details' }));
    expect(detail.getByRole('img', { name: 'Photo taken in Kitchen' })).toHaveAttribute(
      'src',
      '/api/photos/kitchen/image',
    );
    expect(detail.getByText(/Souterrain/)).toBeInTheDocument();
    expect(detail.getByLabelText('Pose')).toHaveTextContent(
      /^Taken in the Kitchen, 1\.6 m above the floor, looking west and slightly down\.$/,
    );
    expect(detail.getByText('Where is the radiator?')).toBeInTheDocument();
    expect(lastScene!.photoMarkers!.find((m) => m.selected)?.id).toBe('kitchen');
  });

  it('opens a photo when its marker is clicked in 3D', async () => {
    const { panel } = await openGallery();
    fireEvent.click(panel.getByRole('tab', { name: /Trash/ }));
    act(() => lastScene!.onSelectPhoto!('hallway'));
    expect(panel.getByRole('tab', { name: /Photos/, hidden: true })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(
      within(panel.getByRole('group', { name: 'Photo details' })).getByLabelText('Note'),
    ).toHaveTextContent('Coat rack');
  });

  it('says where each heading came from and marks measured ones in 3D', async () => {
    const measured = testPhoto({
      id: 'measured',
      sensors: {
        source: 'sensor',
        alpha: 271.5,
        beta: 84,
        gamma: -2,
        absolute: true,
        compassAccuracy: 12,
        screenAngle: 90,
        declination: 3,
        calibrationOffset: -7,
        trueBearing: 84.4,
        yaw: 0,
        pitch: 0,
      },
    });
    const byHand = testPhoto({
      id: 'by-hand',
      sensors: { source: 'manual', yaw: 0, pitch: 0 },
      takenAt: '2026-03-02T10:00:00.000Z',
      capturedRoomName: 'Kitchen',
      room: { id: RoomId.parse('souterrain-kitchen'), name: 'Kitchen' },
    });
    const { panel } = await openGallery({
      photos: [upstairs, garden, byHand, measured],
      requests: [],
    });
    const source = () =>
      within(panel.getByRole('group', { name: 'Photo details' })).getByLabelText('Heading source');

    fireEvent.click(panel.getByRole('img', { name: /^Hallway,/ }));
    expect(source()).toHaveTextContent(
      'Heading measured by the phone: true bearing 84° · ±12° · declination +3° · calibration -7° · screen turned 90°.',
    );
    fireEvent.click(panel.getByRole('button', { name: 'Close photo details' }));
    fireEvent.click(panel.getByRole('img', { name: /^Kitchen,/ }));
    expect(source()).toHaveTextContent('Heading set by hand (compass off).');
    fireEvent.click(panel.getByRole('button', { name: 'Close photo details' }));
    fireEvent.click(panel.getByRole('img', { name: /^Old room,/ }));
    expect(source()).toHaveTextContent('no sensor data');

    expect(Object.fromEntries(lastScene!.photoMarkers!.map((m) => [m.id, m.measured]))).toEqual({
      measured: true,
      'by-hand': false,
      upstairs: false,
      garden: false,
    });
    expect(panel.getByText(/a ring around a camera marks a measured heading/)).toBeInTheDocument();
  });

  it('keeps showing a photo whose room is not in this model', async () => {
    const { panel } = await openGallery();
    fireEvent.click(panel.getByRole('img', { name: /^Old room,/ }));
    const detail = within(panel.getByRole('group', { name: 'Photo details' }));
    expect(detail.getByText('Old room')).toBeInTheDocument();
    expect(detail.getByText('(room not in this model)')).toBeInTheDocument();
    expect(markerIds()).toContain('upstairs');
    expect(
      within(panel.getByLabelText('Room')).getByText('Old room (not in this model)'),
    ).toBeInTheDocument();
  });

  it('shows the note and the tags read-only in view mode, and writes nothing', async () => {
    const { api, panel } = await openGallery();
    fireEvent.click(panel.getByRole('img', { name: /^Hallway,/ }));
    const detail = within(panel.getByRole('group', { name: 'Photo details' }));
    expect(detail.getByLabelText('Note')).toHaveTextContent('Coat rack');
    expect(within(detail.getByRole('list', { name: 'Tags' })).getByText('wall')).toBeVisible();
    expect(detail.getByText('Press Edit to change the note or the tags.')).toBeInTheDocument();
    expect(detail.queryByRole('textbox')).toBeNull();
    expect(detail.queryByRole('checkbox')).toBeNull();
    expect(detail.queryByRole('button', { name: 'Save note' })).toBeNull();
    expect(detail.queryByText('Saved at once, with no undo')).toBeNull();
    expect(api.calls('PATCH', /\/api\/photos\//)).toEqual([]);
  });

  it('edits the note and the tags in edit mode', async () => {
    const { api, panel } = await openGallery();
    enterEditMode();
    fireEvent.click(panel.getByRole('img', { name: /^Hallway,/ }));
    const detail = within(panel.getByRole('group', { name: 'Photo details' }));

    fireEvent.change(detail.getByLabelText('Note'), { target: { value: 'Coat rack, 1.2 m wide' } });
    fireEvent.click(detail.getByRole('button', { name: 'Save note' }));
    await waitFor(() => expect(api.photos.get('hallway')!.note).toBe('Coat rack, 1.2 m wide'));

    fireEvent.click(detail.getByRole('checkbox', { name: 'window' }));
    await waitFor(() => expect(api.photos.get('hallway')!.tags).toEqual(['wall', 'window']));
    await waitFor(() => expect(detail.getByRole('checkbox', { name: 'window' })).toBeEnabled());
    expect(detail.getByRole('checkbox', { name: 'window' })).toBeChecked();
    fireEvent.click(detail.getByRole('checkbox', { name: 'wall' }));
    await waitFor(() => expect(api.photos.get('hallway')!.tags).toEqual(['window']));
    await waitFor(() => expect(detail.getByLabelText('New tag')).toBeEnabled());
    fireEvent.change(detail.getByLabelText('New tag'), { target: { value: ' Radiator ' } });
    fireEvent.submit(detail.getByLabelText('New tag'));
    await waitFor(() => expect(api.photos.get('hallway')!.tags).toEqual(['window', 'radiator']));
    expect(await detail.findByRole('checkbox', { name: 'radiator' })).toBeChecked();
  });

  describe('view from here', () => {
    it('moves the 3D camera to the pose of the photo and back', async () => {
      const { panel } = await openGallery();
      fireEvent.click(panel.getByRole('img', { name: /^Hallway,/ }));
      fireEvent.click(panel.getByRole('button', { name: 'View from here' }));

      expect(lastScene!.viewpoint).toEqual({
        pose: hallway.pose,
        roll: 0,
        fovH: 1.2,
        aspect: 4 / 3,
      });
      expect(new Set(lastScene!.scene.walls.map((w) => w.levelId)).size).toBe(3);
      expect(lastScene!.labels).toEqual([]);
      expect(markerIds()).toEqual([]);

      fireEvent.click(panel.getByRole('button', { name: 'Leave this view' }));
      expect(lastScene!.viewpoint).toBeUndefined();
      expect(markerIds()).toHaveLength(4);
    });

    it("is one view at a time with a camera's look, and leaving goes back to the orbit", async () => {
      const cameraId = 'souterrain-emeet-pixy-1';
      const placements = [testPlacement({ id: cameraId, typeId: typeId('electric.emeet-pixy') })];
      const { panel } = await openGallery({ placements });
      fireEvent.click(panel.getByRole('img', { name: /^Hallway,/ }));
      fireEvent.click(panel.getByRole('button', { name: 'View from here' }));
      expect(lastScene?.viewpoint?.pose).toEqual(hallway.pose);
      act(() => lookStore.through(cameraId));
      await waitFor(() => expect(lastScene?.viewpoint?.near).toBe(0.02));
      expect(panel.getByRole('button', { name: 'View from here' })).toBeInTheDocument();
      expect(document.querySelector('.photo-overlay')).toBeNull();
      fireEvent.click(panel.getByRole('button', { name: 'View from here' }));
      expect(lookStore.looking()).toBeUndefined();
      expect(lastScene?.viewpoint?.pose).toEqual(hallway.pose);
      fireEvent.click(panel.getByRole('button', { name: 'Leave this view' }));
      expect(lastScene?.viewpoint).toBeUndefined();
      expect(lookStore.looking()).toBeUndefined();
    });

    it('keeps the same view when the lists are reloaded', async () => {
      const { api, panel } = await openGallery();
      enterEditMode();
      fireEvent.click(panel.getByRole('img', { name: /^Hallway,/ }));
      fireEvent.click(panel.getByRole('button', { name: 'View from here' }));
      const before = lastScene!.viewpoint;

      const detail = within(panel.getByRole('group', { name: 'Photo details' }));
      fireEvent.change(detail.getByLabelText('Note'), { target: { value: 'Still here' } });
      fireEvent.click(detail.getByRole('button', { name: 'Save note' }));
      await waitFor(() => expect(api.photos.get('hallway')!.note).toBe('Still here'));
      await waitFor(() => expect(detail.queryByRole('button', { name: 'Save note' })).toBeNull());
      expect(lastScene!.viewpoint).toBe(before);
    });

    it('lays the photo over the view at a chosen opacity', async () => {
      const { panel } = await openGallery();
      fireEvent.click(panel.getByRole('img', { name: /^Hallway,/ }));
      expect(panel.queryByRole('checkbox', { name: /Lay the photo over/ })).not.toBeInTheDocument();
      fireEvent.click(panel.getByRole('button', { name: 'View from here' }));
      expect(document.querySelector('.photo-overlay')).toBeNull();

      fireEvent.click(panel.getByRole('checkbox', { name: /Lay the photo over/ }));
      const overlay = document.querySelector<HTMLImageElement>('.photo-overlay')!;
      expect(overlay).toHaveAttribute('src', '/api/photos/hallway/image');
      expect(overlay.style.opacity).toBe('0.5');
      act(() => {
        const opacity = panel.getByRole('slider', { name: 'Opacity' }) as HTMLElement & {
          value: string;
        };
        opacity.value = '80';
        fireEvent.input(opacity);
      });
      expect(overlay.style.opacity).toBe('0.8');

      fireEvent.click(panel.getByRole('button', { name: 'Close photo details' }));
      expect(lastScene!.viewpoint).toBeUndefined();
      expect(document.querySelector('.photo-overlay')).toBeNull();
    });
  });

  describe('correcting the pose', () => {
    const deg = (d: number) => (d * Math.PI) / 180;

    it('turns, tilts and widens the view live, then saves it into the history', async () => {
      const { api, panel } = await openGallery();
      fireEvent.click(panel.getByRole('img', { name: /^Hallway,/ }));
      expect(panel.queryByRole('group', { name: 'Correct the pose' })).toBeNull();
      fireEvent.click(panel.getByRole('button', { name: 'View from here' }));
      fireEvent.click(panel.getByRole('checkbox', { name: /Lay the photo over/ }));
      const editor = within(panel.getByRole('group', { name: 'Correct the pose' }));
      expect(editor.getByRole('button', { name: 'Save pose' })).toBeDisabled();

      fireEvent.change(editor.getByLabelText('Heading in degrees'), { target: { value: '15' } });
      fireEvent.click(editor.getByRole('button', { name: 'Pitch −1°' }));
      fireEvent.click(editor.getByRole('button', { name: 'Pitch −1°' }));
      fireEvent.change(editor.getByLabelText('Field of view in degrees'), {
        target: { value: '61' },
      });
      const live = lastScene!.viewpoint!;
      expect(live.pose.position).toEqual(hallway.pose.position);
      expect(live.pose.yaw).toBeCloseTo(deg(-15));
      expect(live.pose.pitch).toBeCloseTo(deg(-2));
      expect(live.fovH).toBeCloseTo(deg(61));
      expect(document.querySelector('.photo-overlay')).not.toBeNull();
      expect(api.photos.get('hallway')!.pose).toEqual(hallway.pose);

      fireEvent.click(editor.getByRole('button', { name: 'Save pose' }));
      await waitFor(() => expect(api.photos.get('hallway')!.pose.yaw).toBeCloseTo(deg(-15)));
      const [patch] = api.calls('PATCH', /\/api\/photos\/hallway$/);
      const body = JSON.parse(String(patch![1]!.body)) as Record<string, unknown>;
      expect(Object.keys(body).sort()).toEqual(['pose', 'poseReason']);
      expect(api.photos.get('hallway')!.pose.fovH).toBeCloseTo(deg(61));
      expect(body).not.toHaveProperty('sensors');

      const history = within(await panel.findByRole('list', { name: 'Pose history' }));
      expect(
        history.getByText(/you: 0° · pitch 0° · view 69° → 15° · pitch -2° · view 61°/),
      ).toBeInTheDocument();
      expect(editor.getByRole('button', { name: 'Save pose' })).toBeDisabled();
    });

    it('undoes a saved correction', async () => {
      const { api, panel } = await openGallery();
      fireEvent.click(panel.getByRole('img', { name: /^Hallway,/ }));
      fireEvent.click(panel.getByRole('button', { name: 'View from here' }));
      const editor = within(panel.getByRole('group', { name: 'Correct the pose' }));
      fireEvent.click(editor.getByRole('button', { name: 'Heading +1°' }));
      fireEvent.click(editor.getByRole('button', { name: 'Save pose' }));
      const history = within(await panel.findByRole('list', { name: 'Pose history' }));
      fireEvent.click(await history.findByRole('button', { name: 'Undo' }));
      await waitFor(() => expect(api.photos.get('hallway')!.pose.yaw).toBeCloseTo(0));
      await waitFor(() => expect(history.getAllByRole('listitem')).toHaveLength(2));
      expect(history.getByText(/undid a change/)).toBeInTheDocument();
    });

    it('resets an unsaved change and leaves the view at the stored pose', async () => {
      const { panel } = await openGallery();
      fireEvent.click(panel.getByRole('img', { name: /^Hallway,/ }));
      fireEvent.click(panel.getByRole('button', { name: 'View from here' }));
      const editor = within(panel.getByRole('group', { name: 'Correct the pose' }));
      fireEvent.click(editor.getByRole('button', { name: 'Heading +1°' }));
      expect(lastScene!.viewpoint!.pose.yaw).toBeCloseTo(deg(-1));
      fireEvent.click(editor.getByRole('button', { name: 'Reset' }));
      expect(lastScene!.viewpoint).toEqual({
        pose: hallway.pose,
        roll: 0,
        fovH: 1.2,
        aspect: 4 / 3,
      });
      fireEvent.click(editor.getByRole('button', { name: 'Heading +1°' }));
      fireEvent.click(panel.getByRole('button', { name: 'Leave this view' }));
      fireEvent.click(panel.getByRole('button', { name: 'View from here' }));
      expect(lastScene!.viewpoint).toEqual({
        pose: hallway.pose,
        roll: 0,
        fovH: 1.2,
        aspect: 4 / 3,
      });
    });
  });

  describe('trash', () => {
    it('deletes into the trash and restores', async () => {
      const { api, panel } = await openGallery();
      fireEvent.click(panel.getByRole('img', { name: /^Hallway,/ }));
      fireEvent.click(panel.getByRole('button', { name: 'Delete' }));

      expect(await panel.findByRole('tab', { name: 'Photos (3)' })).toBeInTheDocument();
      expect(api.photos.get('hallway')!.deletedAt).not.toBeNull();
      expect(markerIds()).toEqual(['garden', 'upstairs', 'kitchen']);

      fireEvent.click(panel.getByRole('tab', { name: 'Trash (1)' }));
      expect(panel.getByText(/stay here for 30 days/)).toBeInTheDocument();
      expect(panel.getByText(/Deleted for good on/)).toBeInTheDocument();
      fireEvent.click(panel.getByRole('button', { name: 'Restore' }));
      expect(await panel.findByRole('tab', { name: 'Photos (4)' })).toBeInTheDocument();
      expect(panel.getByText('The trash is empty.')).toBeInTheDocument();
    });

    const inTrash = { deletedAt: '2026-03-05T00:00:00.000Z', purgeAt: '2026-04-04T00:00:00.000Z' };

    it('deletes for good only after asking', async () => {
      const { api, panel } = await openGallery({
        photos: [
          hallway,
          kitchen,
          garden,
          upstairs,
          { ...testPhoto({ id: 'blurry' }), ...inTrash },
        ],
      });
      fireEvent.click(panel.getByRole('tab', { name: 'Trash (1)' }));
      fireEvent.click(panel.getByRole('button', { name: 'Delete for good' }));
      expect(asked()).toHaveAccessibleName('Delete this photo for good?');
      expect(asked()).toHaveAccessibleDescription('This cannot be undone.');
      answer('Cancel');
      expect(api.photos.has('blurry')).toBe(true);

      fireEvent.click(panel.getByRole('button', { name: 'Delete for good' }));
      answer('Delete for good');
      expect(await panel.findByRole('tab', { name: 'Trash (0)' })).toBeInTheDocument();
      expect(api.photos.has('blurry')).toBe(false);
      expect(api.photos.size).toBe(4);
    });

    it('empties the trash of photos and requests', async () => {
      const { api, panel } = await openGallery({
        photos: [
          hallway,
          kitchen,
          garden,
          upstairs,
          { ...testPhoto({ id: 'blurry' }), ...inTrash },
        ],
        requests: [open, { ...done, ...inTrash }],
      });
      fireEvent.click(panel.getByRole('tab', { name: 'Trash (2)' }));
      expect(panel.getByText('Request: Where is the radiator?')).toBeInTheDocument();
      fireEvent.click(panel.getByRole('button', { name: 'Empty trash' }));
      answer('Delete for good');
      expect(await panel.findByText('The trash is empty.')).toBeInTheDocument();
      expect([...api.photos.keys()]).toEqual(['hallway', 'kitchen', 'garden', 'upstairs']);
      expect([...api.requests.keys()]).toEqual(['request-1']);
    });

    it('never purges a photo that is not in the trash', async () => {
      const { api } = await openGallery();
      const res = await fetch('/api/photos/hallway/purge', { method: 'POST' });
      expect(res.status).toBe(409);
      expect(api.photos.has('hallway')).toBe(true);
    });
  });

  describe('requests', () => {
    it('lists requests and jumps to the photos that answer one', async () => {
      const { panel } = await openGallery();
      fireEvent.click(panel.getByRole('tab', { name: 'Requests (1)' }));
      const items = panel.getAllByRole('listitem');
      expect(items).toHaveLength(2);
      expect(items[0]).toHaveTextContent('How wide is the window above the sink?');
      expect(items[0]).toHaveTextContent('Kitchen · Souterrain · asked by an agent · open');
      expect(items[1]).toHaveTextContent('fulfilled · 1 photo(s)');
      const [asked, answered] = items.map((item) => within(item));
      expect(answered?.queryByRole('button', { name: 'Reopen' })).toBeNull();
      expect(answered?.queryByRole('button', { name: 'Withdraw' })).toBeNull();
      expect(asked?.queryByRole('button', { name: 'Reopen' })).toBeNull();
      expect(asked?.getByRole('button', { name: 'Withdraw' })).toBeInTheDocument();

      fireEvent.click(within(items[1]!).getByRole('button', { name: 'Show photos' }));
      expect(panel.getByRole('tab', { name: /Photos/, hidden: true })).toHaveAttribute(
        'aria-selected',
        'true',
      );
      expect(panel.getByLabelText('Request')).toHaveValue('request-done');
      expect(markerIds()).toEqual(['kitchen']);
      expect(panel.getByRole('group', { name: 'Photo details' })).toBeInTheDocument();
      fireEvent.click(panel.getByRole('button', { name: 'Close photo details' }));
      expect(panel.getByRole('group', { name: 'Filter · 1 set' })).toHaveAttribute('open');
    });

    it('cancels, reopens and deletes a request', async () => {
      const { api, panel } = await openGallery();
      fireEvent.click(panel.getByRole('tab', { name: 'Requests (1)' }));
      fireEvent.click(panel.getByRole('button', { name: 'Withdraw' }));
      expect(await panel.findByRole('tab', { name: 'Requests (0)' })).toBeInTheDocument();
      expect(api.requests.get('request-1')!.status).toBe('cancelled');

      fireEvent.click(panel.getAllByRole('button', { name: 'Reopen' })[0]!);
      expect(await panel.findByRole('tab', { name: 'Requests (1)' })).toBeInTheDocument();

      fireEvent.click(panel.getAllByRole('button', { name: 'Delete' })[0]!);
      expect(await panel.findByRole('tab', { name: 'Trash (1)' })).toBeInTheDocument();
      expect(api.requests.get('request-1')!.deletedAt).not.toBeNull();
    });
  });

  describe('a request that changed meanwhile', () => {
    it('shows the refusal of a move the request no longer allows', async () => {
      const { api, panel } = await openGallery();
      fireEvent.click(panel.getByRole('tab', { name: 'Requests (1)' }));
      api.requests.set(
        'request-1',
        testRequest({
          status: 'fulfilled',
          photoIds: ['hallway'],
          closedAt: '2026-03-02T09:00:00.000Z',
        }),
      );
      fireEvent.click(panel.getByRole('button', { name: 'Withdraw' }));
      expect(await panel.findByRole('alert')).toHaveTextContent(
        'The change to the photos was not saved. It was changed somewhere else in the meantime.',
      );
      fireEvent.click(panel.getByRole('button', { name: 'Details' }));
      expect(panel.getByText(/a fulfilled request cannot become cancelled/)).toBeVisible();
      expect(panel.getByText(/a fulfilled request cannot become cancelled/)).toHaveTextContent(
        /^POST \/api\/photo-requests\/request-1\/cancel failed: /,
      );
      expect(api.requests.get('request-1')?.status).toBe('fulfilled');
    });
  });

  describe('while walking', () => {
    it('shows open requests as ghost figures and answers the one the figure is sent to', async () => {
      fakeApi({ photos: [hallway], requests: [open, done] });
      render(<App />);
      fireEvent.click(await screen.findByRole('button', { name: /Walk and take photos/ }));

      await waitFor(() => expect(lastScene!.requestGhosts).toHaveLength(1));
      expect(lastScene!.requestGhosts![0]).toEqual({
        id: 'request-1',
        position: [3, -1.2, -2],
        yaw: 1.5,
        pitch: 0,
        active: false,
      });

      fireEvent.click(screen.getByRole('button', { name: 'Requests (1)' }));
      const list = within(screen.getByRole('list', { name: 'Open photo requests' }));
      expect(list.getByText('How wide is the window above the sink?')).toBeInTheDocument();
      fireEvent.click(list.getByRole('button', { name: 'Go there' }));

      expect(lastScene!.walk!.figure.current).toMatchObject({ x: 3, z: -2, y: -1.2, yaw: 1.5 });
      expect(lastScene!.requestGhosts![0]!.active).toBe(true);
      expect(await screen.findByRole('status', { name: 'Photo request here' })).toHaveTextContent(
        'How wide is the window above the sink?',
      );
    });

    it('hides the requests with a switch that is kept, but still answers a chosen one', async () => {
      fakeApi({ photos: [hallway], requests: [open] });
      const view = render(<App />);
      const walk = async () => {
        fireEvent.click(await screen.findByRole('button', { name: /Walk and take photos/ }));
        await waitFor(() => expect(lastScene?.walk).toBeDefined());
      };
      const options = () => fireEvent.click(screen.getByRole('button', { name: 'Walk options' }));
      const toggle = () => screen.getByRole('switch', { name: 'Photo requests' });
      const list = () => {
        fireEvent.click(screen.getByRole('button', { name: /^Requests \(1\)/ }));
        return within(screen.getByRole('list', { name: 'Open photo requests' }));
      };
      const ghosts = () => lastScene?.requestGhosts?.map((g) => g.id);
      const marks = () => document.querySelectorAll('.map-request').length;
      const banner = () => screen.queryByRole('status', { name: 'Photo request here' });
      const enlarge = () => fireEvent.click(screen.getByRole('button', { name: /Tap to enlarge/ }));
      const shrink = () => fireEvent.click(screen.getByRole('button', { name: 'Close the map' }));
      const expectShown = (shown: boolean) => {
        expect(ghosts()).toEqual(shown ? ['request-1'] : []);
        expect(banner() !== null).toBe(shown);
        enlarge();
        expect(marks()).toBe(shown ? 1 : 0);
        shrink();
      };

      await walk();
      await waitFor(() => expect(ghosts()).toEqual(['request-1']));
      fireEvent.click(list().getByRole('button', { name: 'Go there' }));
      expectShown(true);

      options();
      expect(toggle()).toBeChecked();
      fireEvent.click(toggle());
      options();
      expectShown(false);

      fireEvent.click(list().getByRole('button', { name: 'Answer this' }));
      fireEvent.click(screen.getByRole('button', { name: /^Requests \(1\)/ }));
      expectShown(true);
      fireEvent.click(list().getByRole('button', { name: 'Answering this' }));
      fireEvent.click(screen.getByRole('button', { name: /^Requests \(1\)/ }));
      expectShown(false);
      fireEvent.click(list().getByRole('button', { name: 'Go there' }));
      expectShown(true);

      view.unmount();
      render(<App />);
      await walk();
      await screen.findByRole('button', { name: /^Requests \(1\)/ });
      expectShown(false);
      options();
      expect(toggle()).not.toBeChecked();
      fireEvent.click(toggle());
      options();
      expect(ghosts()).toEqual(['request-1']);
    });

    it('shows the photo markers in the overview and opens the gallery from one', async () => {
      fakeApi({ photos: [hallway, upstairs] });
      render(<App />);
      fireEvent.click(await screen.findByRole('button', { name: /Walk and take photos/ }));
      await waitFor(() => expect(lastScene!.walk).toBeDefined());
      expect(markerIds()).toEqual([]);
      fireEvent.click(screen.getByRole('button', { name: 'Overview' }));
      await waitFor(() => expect(markerIds()).toEqual(['hallway']));

      act(() => lastScene!.onSelectPhoto!('hallway'));
      expect(lastScene!.walk).toBeUndefined();
      expect(
        within(screen.getByRole('region', { name: 'Photos' })).getByRole('group', {
          name: 'Photo details',
        }),
      ).toBeInTheDocument();
    });
  });
});
