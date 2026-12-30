import { answer, asked } from './test/ask';
import { RoomId } from '@my-home/shared';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import './home-viewer/home-viewer';
import type { SceneProps } from './scene/Scene';
import { fakeApi } from './test/fakeApi';
import { testGeneratedImage, testPhoto } from './test/fixtures';

import { useLoadingScreenGone } from './test/shownScene';

let lastScene: SceneProps | undefined;
vi.mock('./scene/Scene', () => ({
  Scene: (props: SceneProps) => {
    lastScene = props;
    useLoadingScreenGone();
    return <div data-testid="scene" />;
  },
}));

const hallway = testPhoto({ id: 'hallway' });
const kitchen = testPhoto({
  id: 'kitchen',
  capturedRoomId: RoomId.parse('souterrain-kitchen'),
  capturedRoomName: 'Kitchen',
  room: { id: RoomId.parse('souterrain-kitchen'), name: 'Kitchen' },
  takenAt: '2026-03-02T10:00:00.000Z',
});
const CLEANUP = 'ai-00000000-0000-4000-8000-000000000001';
const RENDER = 'ai-00000000-0000-4000-8000-000000000002';
const GEOMETRY = 'ai-00000000-0000-4000-8000-000000000003';
const TEXTURE = 'ai-00000000-0000-4000-8000-000000000004';
const cleanup = testGeneratedImage({
  id: CLEANUP,
  sources: [{ kind: 'photo', id: 'hallway', role: 'base', status: 'current' }],
});
const modelRender = testGeneratedImage({
  id: RENDER,
  kind: 'model-render',
  generator: 'my-home',
  prompt: '',
  template: null,
  model: null,
  sources: [],
});
const geometry = testGeneratedImage({
  id: GEOMETRY,
  kind: 'geometry',
  template: 'geometry@2',
  sources: [
    { kind: 'photo', id: 'kitchen', role: 'base', status: 'current' },
    { kind: 'generated', id: RENDER, role: 'geometry', status: 'current' },
  ],
});
const texture = testGeneratedImage({
  id: TEXTURE,
  kind: 'texture',
  sources: [{ kind: 'photo', id: 'gone', role: 'reference', status: 'missing' }],
});

async function openGallery(options: Parameters<typeof fakeApi>[0] = {}) {
  const api = fakeApi({
    photos: [kitchen, hallway],
    generated: [geometry, modelRender, cleanup],
    ...options,
  });
  render(<App />);
  fireEvent.click(await screen.findByRole('button', { name: 'Tools' }));
  fireEvent.click(await screen.findByRole('button', { name: /Photos \(2\)/ }));
  const panel = within(await screen.findByRole('region', { name: 'Photos' }));
  await panel.findByRole('region', { name: 'Generated images' });
  return { api, panel };
}
const generatedTiles = (panel: ReturnType<typeof within>): HTMLElement[] => {
  const list: HTMLElement = panel.getByRole('region', { name: 'Generated images' });
  return [...list.querySelectorAll<HTMLImageElement>(':scope > .thumbnails img')];
};
const details = (panel: ReturnType<typeof within>) =>
  within(panel.getByRole('group', { name: 'Generated image details' }));

describe('generated images in the photo library', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    localStorage.clear();
    lastScene = undefined;
    window.history.replaceState(null, '', '/');
  });

  it('lists them apart from the photos, each marked with who made it, its kind and status', async () => {
    const { panel } = await openGallery();
    expect(panel.getByRole('heading', { name: 'Generated images (3)' })).toBeInTheDocument();
    expect(generatedTiles(panel).map((img) => img.getAttribute('alt'))).toEqual([
      expect.stringMatching(/^AI generated · Geometry · pending · /),
      expect.stringMatching(/^Rendered from the model · Model render · pending · /),
      expect.stringMatching(/^AI generated · Cleanup · pending · /),
    ]);
    expect(generatedTiles(panel)[0]).toHaveAttribute(
      'src',
      `/api/generated-images/${GEOMETRY}/thumbnail`,
    );
    expect(panel.getByRole('tab', { name: 'Photos (2)' })).toBeInTheDocument();
  });

  it('never makes a generated image a camera marker', async () => {
    await openGallery();
    await waitFor(() =>
      expect(lastScene?.photoMarkers?.map((m) => m.id)).toEqual(['kitchen', 'hallway']),
    );
  });

  it('offers no filter and no list while there is no generated image', async () => {
    fakeApi({ photos: [hallway] });
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Tools' }));
    fireEvent.click(await screen.findByRole('button', { name: /Photos \(1\)/ }));
    const panel = within(await screen.findByRole('region', { name: 'Photos' }));
    await panel.findByRole('img', { name: /^Hallway,/ });
    expect(panel.queryByLabelText('AI generated')).toBeNull();
    expect(panel.queryByRole('region', { name: 'Generated images' })).toBeNull();
    expect(panel.queryByRole('alert')).toBeNull();
  });

  it('filters: only generated, only model renders, only photos, and by kind', async () => {
    const { panel } = await openGallery();
    fireEvent.change(panel.getByLabelText('AI generated'), { target: { value: 'renders' } });
    expect(panel.queryByRole('img', { name: /^Hallway,/ })).toBeNull();
    expect(generatedTiles(panel).map((img) => img.getAttribute('alt'))).toEqual([
      expect.stringMatching(/Model render/),
    ]);
    expect(panel.queryByLabelText('Kind')).toBeNull();

    fireEvent.change(panel.getByLabelText('AI generated'), { target: { value: 'ai' } });
    expect(panel.queryByRole('img', { name: /^Hallway,/ })).toBeNull();
    expect(generatedTiles(panel).map((img) => img.getAttribute('alt'))).toEqual([
      expect.stringMatching(/Geometry/),
      expect.stringMatching(/Cleanup/),
    ]);
    expect(lastScene?.photoMarkers).toEqual([]);

    fireEvent.change(panel.getByLabelText('Kind'), { target: { value: 'cleanup' } });
    expect(panel.getByRole('heading', { name: 'Generated images (1)' })).toBeInTheDocument();

    fireEvent.change(panel.getByLabelText('AI generated'), { target: { value: 'none' } });
    expect(panel.getByRole('img', { name: /^Hallway,/ })).toBeInTheDocument();
    expect(panel.queryByRole('region', { name: 'Generated images' })).toBeNull();
    expect(panel.queryByLabelText('Kind')).toBeNull();

    fireEvent.click(panel.getByRole('button', { name: 'Clear filters' }));
    expect(generatedTiles(panel)).toHaveLength(3);
  });

  it("a room filter keeps the images made from that room's photos", async () => {
    const { panel } = await openGallery();
    fireEvent.change(panel.getByLabelText('Room'), { target: { value: 'souterrain-kitchen' } });
    expect(generatedTiles(panel).map((img) => img.getAttribute('alt'))).toEqual([
      expect.stringMatching(/Geometry/),
    ]);
  });

  it('shows an image with its sources, template and prompt, and leads to its source photo', async () => {
    const { panel } = await openGallery();
    fireEvent.click(generatedTiles(panel)[0]!);
    const detail = details(panel);
    expect(detail.getByText('AI generated')).toBeInTheDocument();
    expect(
      detail.getByText('Not a photo: it may show things that are not there.'),
    ).toBeInTheDocument();
    expect(detail.getByText(GEOMETRY)).toBeInTheDocument();
    expect(detail.getByText(/geometry@2 · codex default/)).toBeInTheDocument();
    expect(detail.getByText('Remove the mess from this room photo.')).toBeInTheDocument();
    const sources = within(detail.getByRole('list', { name: 'Sources' }));
    expect(sources.getByRole('button', { name: /^Photo: Kitchen/ })).toBeInTheDocument();
    expect(panel.queryByRole('button', { name: 'View from here' })).toBeNull();

    fireEvent.click(
      sources.getByRole('button', { name: /^Rendered from the model: Model render/ }),
    );
    expect(details(panel).getByText('Made from the model alone.')).toBeInTheDocument();
    expect(details(panel).getByText(/A render of the model/)).toBeInTheDocument();

    fireEvent.click(generatedTiles(panel)[0]!);
    fireEvent.click(
      within(details(panel).getByRole('list', { name: 'Sources' })).getByRole('button', {
        name: /^Photo: Kitchen/,
      }),
    );
    const photo = within(panel.getByRole('group', { name: 'Photo details' }));
    expect(photo.getByRole('img', { name: 'Photo taken in Kitchen' })).toBeInTheDocument();
    const from = within(photo.getByRole('group', { name: 'Generated from this photo' }));
    expect(from.getByText('Generated from this photo (1)')).toBeInTheDocument();
    fireEvent.click(from.getByRole('img'));
    expect(details(panel).getByText(GEOMETRY)).toBeInTheDocument();
  });

  it('"only photos" also hides the images generated from a photo in its details', async () => {
    const { panel } = await openGallery();
    fireEvent.click(panel.getByRole('img', { name: /^Kitchen,/ }));
    const photo = within(panel.getByRole('group', { name: 'Photo details' }));
    expect(photo.getByRole('group', { name: 'Generated from this photo' })).toBeInTheDocument();

    fireEvent.change(panel.getByLabelText('AI generated'), { target: { value: 'none' } });
    expect(photo.queryByRole('group', { name: 'Generated from this photo' })).toBeNull();
    expect(panel.getByRole('group', { name: 'Photo details' })).toBeInTheDocument();
  });

  it('says when a source is no longer stored, and tiles a texture', async () => {
    const { panel } = await openGallery({ generated: [texture] });
    fireEvent.click(generatedTiles(panel)[0]!);
    const detail = details(panel);
    expect(detail.getByText(/A photo that is no longer stored/)).toBeInTheDocument();
    expect(
      detail.getByRole('img', { name: 'The texture tiled three by three' }).getAttribute('style'),
    ).toContain(`/api/generated-images/${TEXTURE}/image`);
  });

  it('the owner approves and rejects', async () => {
    const { api, panel } = await openGallery();
    fireEvent.click(generatedTiles(panel)[2]!);
    fireEvent.click(details(panel).getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(api.generated.get(CLEANUP)!.status).toBe('approved'));
    expect(await details(panel).findByText('approved')).toBeInTheDocument();
    expect(generatedTiles(panel)[2]).toHaveAttribute(
      'alt',
      expect.stringMatching(/Cleanup · approved/),
    );
    const bodies = () => api.calls('PATCH', /generated-images/).map(([, init]) => init?.body);
    expect(bodies()).toEqual(['{"version":1,"status":"approved"}']);
    expect(details(panel).queryByRole('button', { name: 'Reject' })).toBeNull();

    fireEvent.click(details(panel).getByRole('button', { name: 'Back to pending' }));
    await waitFor(() => expect(api.generated.get(CLEANUP)?.status).toBe('pending'));
    expect(bodies()[1]).toBe('{"version":2,"status":"pending"}');
    fireEvent.click(await details(panel).findByRole('button', { name: 'Reject' }));
    await waitFor(() => expect(api.generated.get(CLEANUP)?.status).toBe('rejected'));
    expect(await details(panel).findByText('rejected')).toBeInTheDocument();
  });

  it('says so when the image changed elsewhere, and keeps its status', async () => {
    const { api, panel } = await openGallery();
    fireEvent.click(generatedTiles(panel)[2]!);
    api.generated.set(CLEANUP, testGeneratedImage({ ...cleanup, version: 2 }));
    fireEvent.click(details(panel).getByRole('button', { name: 'Approve' }));
    expect(await panel.findByRole('alert')).toBeInTheDocument();
    expect(api.generated.get(CLEANUP)?.status).toBe('pending');
  });

  it('says so when the server refuses an approval', async () => {
    const { api, panel } = await openGallery({ actor: 'agent' });
    fireEvent.click(generatedTiles(panel)[2]!);
    fireEvent.click(details(panel).getByRole('button', { name: 'Approve' }));
    expect(await panel.findByRole('alert')).toHaveTextContent('Only the owner approves');
    expect(api.generated.get(CLEANUP)!.status).toBe('pending');
  });

  it('deletes into the trash, restores, and deletes for good after asking', async () => {
    const { api, panel } = await openGallery();
    fireEvent.click(generatedTiles(panel)[2]!);
    fireEvent.click(details(panel).getByRole('button', { name: 'Delete' }));
    expect(await panel.findByRole('heading', { name: 'Generated images (2)' })).toBeInTheDocument();
    expect(api.generated.get(CLEANUP)!.deletedAt).not.toBeNull();

    fireEvent.click(await panel.findByRole('tab', { name: 'Trash (1)' }));
    expect(panel.getByText(/^AI generated · Cleanup · pending · /)).toBeInTheDocument();
    fireEvent.click(panel.getByRole('button', { name: 'Restore' }));
    expect(await panel.findByRole('tab', { name: 'Trash (0)' })).toBeInTheDocument();
    expect(api.generated.get(CLEANUP)!.deletedAt).toBeNull();

    fireEvent.click(panel.getByRole('tab', { name: 'Photos (2)' }));
    fireEvent.click(generatedTiles(panel)[2]!);
    fireEvent.click(details(panel).getByRole('button', { name: 'Delete' }));
    fireEvent.click(await panel.findByRole('tab', { name: 'Trash (1)' }));
    fireEvent.click(panel.getByRole('button', { name: 'Delete for good' }));
    expect(asked()).toHaveAccessibleName('Delete this generated image for good?');
    answer('Delete for good');
    expect(await panel.findByRole('tab', { name: 'Trash (0)' })).toBeInTheDocument();
    expect(api.generated.has(CLEANUP)).toBe(false);
  });

  it('emptying the trash takes the generated images with it', async () => {
    const inTrash = { deletedAt: '2026-03-05T00:00:00.000Z', purgeAt: '2026-04-04T00:00:00.000Z' };
    const { api, panel } = await openGallery({
      generated: [geometry, { ...cleanup, ...inTrash }],
    });
    fireEvent.click(panel.getByRole('tab', { name: 'Trash (1)' }));
    fireEvent.click(panel.getByRole('button', { name: 'Empty trash' }));
    answer('Delete for good');
    expect(await panel.findByRole('tab', { name: 'Trash (0)' })).toBeInTheDocument();
    expect(api.generated.has(CLEANUP)).toBe(false);
  });
});

describe('the Codex limit in the tools', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    localStorage.clear();
    window.history.replaceState(null, '', '/');
  });
  const blocked = {
    blocked: true,
    blockedUntil: '2099-01-01T12:00:00.000Z',
    estimated: true,
    message: 'usage limit',
  };
  const openTools = async () => {
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Tools' }));
    return within(await screen.findByRole('region', { name: 'Tools' }));
  };

  it('says nothing while Codex is not blocked', async () => {
    fakeApi();
    const tools = await openTools();
    await tools.findByRole('button', { name: /Photos \(0\)/ });
    expect(tools.queryByRole('group', { name: 'AI image generation' })).toBeNull();
  });

  it('shows the block with its end, marks an estimate, and the owner clears it', async () => {
    const api = fakeApi({ generationLimit: blocked });
    const tools = await openTools();
    const limit = within(await tools.findByRole('group', { name: 'AI image generation' }));
    expect(limit.getByRole('status')).toHaveTextContent(
      /Codex is blocked until .*2099.* \(estimated\)\. No request is sent until then\./,
    );
    fireEvent.click(limit.getByRole('button', { name: 'Clear the block' }));
    await waitFor(() =>
      expect(tools.queryByRole('group', { name: 'AI image generation' })).toBeNull(),
    );
    expect(api.calls('DELETE', /image-generation\/limit/)).toHaveLength(1);
  });
});
