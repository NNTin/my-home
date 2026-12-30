import type { GeneratedImage } from '@my-home/shared';
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { generatedImagesApi, photosApi } from '../api';
import { NO_FILTERS } from '../photos/filters';
import { NO_GENERATED_IMAGES } from '../photos/useGeneratedImages';
import { usePhotos } from '../photos/usePhotos';
import { fakePhotosApi } from '../test/fakePhotosApi';
import { testGeneratedImage, testPhoto } from '../test/fixtures';
import { PhotosPanel } from './PhotosPanel';

const photo = testPhoto();
const modelRender = (overrides: Parameters<typeof testGeneratedImage>[0] = {}) =>
  testGeneratedImage({
    id: 'ai-00000000-0000-4000-8000-000000000009',
    kind: 'model-render',
    generator: 'my-home',
    sources: [{ kind: 'photo', id: photo.id, role: 'reference', status: 'current' }],
    params: { photoId: photo.id, pose: photo.pose, commit: 'abc1234def' },
    ...overrides,
  });
const cleanup = testGeneratedImage();

async function detail(images: GeneratedImage[]) {
  const api = fakePhotosApi({
    list: vi.fn(async () => ({ items: [photo], total: 1 })),
    requests: vi.fn().mockResolvedValue({ items: [] }),
    trash: vi.fn().mockResolvedValue({ photos: [], requests: [], retentionDays: 30 }),
  });
  function Gallery() {
    const photos = usePhotos('mock-home', api);
    return (
      <PhotosPanel
        photos={photos}
        generated={{ ...NO_GENERATED_IMAGES, images }}
        levels={[]}
        tab="photos"
        onTab={() => undefined}
        selectedId={photo.id}
        onSelect={() => undefined}
        filters={NO_FILTERS}
        onFilters={() => undefined}
        viewing={false}
        onViewFromHere={() => undefined}
        overlay={{ on: false, opacity: 0.5 }}
        onOverlay={() => undefined}
        onClose={() => undefined}
      />
    );
  }
  render(<Gallery />);
  return within(await screen.findByRole('group', { name: 'Photo details' }));
}

const PAIR = 'Photo and model, side by side';

describe('a photo and its model render', () => {
  it('shows the photo and the model side by side, next to the view tools', async () => {
    const shown = await detail([modelRender(), cleanup]);
    const pair = within(shown.getByRole('group', { name: PAIR }));
    const [first, second] = pair.getAllByRole('img');
    expect(first).toHaveAttribute('src', photosApi.imageUrl(photo.id));
    expect(second).toHaveAttribute('src', generatedImagesApi.imageUrl(modelRender().id));
    expect(second).toHaveAccessibleName(/3D model from where the photo was taken/);
    expect(pair.getAllByRole('figure')).toHaveLength(2);
    expect(pair.getByText('Photo')).toBeInTheDocument();
    expect(pair.getByText(/Model · abc1234$/)).toBeInTheDocument();
    expect(pair.queryByText(/before it was changed/)).not.toBeInTheDocument();
    expect(shown.getByRole('button', { name: 'View from here' })).toBeInTheDocument();
    const from = within(shown.getByRole('group', { name: 'Generated from this photo' }));
    expect(from.getByText('Generated from this photo (2)')).toBeInTheDocument();
  });

  it('shows the photo alone when it has no render', async () => {
    const trashed = '2026-03-06T10:00:00.000Z';
    const shown = await detail([cleanup, modelRender({ deletedAt: trashed, purgeAt: trashed })]);
    expect(shown.queryByRole('group', { name: PAIR })).not.toBeInTheDocument();
    expect(shown.getByRole('img', { name: /Photo taken in/ })).toHaveAttribute(
      'src',
      photosApi.imageUrl(photo.id),
    );
    expect(shown.queryByRole('img', { name: /3D model/ })).not.toBeInTheDocument();
  });

  it('says when the render is from a pose the photo no longer has', async () => {
    const before = { ...photo.pose, yaw: photo.pose.yaw + 0.2 };
    const shown = await detail([modelRender({ params: { photoId: photo.id, pose: before } })]);
    const pair = within(shown.getByRole('group', { name: PAIR }));
    expect(pair.getByText(/from the pose before it was changed/)).toBeInTheDocument();
  });
});
