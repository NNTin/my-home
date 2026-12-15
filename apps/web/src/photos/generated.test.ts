import { RoomId } from '@my-home/shared';
import { describe, expect, it } from 'vitest';
import { testGeneratedImage, testPhoto } from '../test/fixtures';
import { filterPhotos, NO_FILTERS } from './filters';
import { filterGenerated, generatedFrom, generatedLabel } from './generated';

const hallway = testPhoto({ id: 'hallway', tags: ['wall'] });
const kitchen = testPhoto({
  id: 'kitchen',
  capturedRoomId: RoomId.parse('souterrain-kitchen'),
  room: { id: RoomId.parse('souterrain-kitchen'), name: 'Kitchen' },
});
const photos = [hallway, kitchen];
const cleanup = testGeneratedImage({
  id: 'ai-00000000-0000-4000-8000-000000000001',
  sources: [{ kind: 'photo', id: 'hallway', role: 'base', status: 'current' }],
});
const render = testGeneratedImage({
  id: 'ai-00000000-0000-4000-8000-000000000002',
  kind: 'model-render',
  generator: 'my-home',
  sources: [],
});
const geometry = testGeneratedImage({
  id: 'ai-00000000-0000-4000-8000-000000000003',
  kind: 'geometry',
  status: 'approved',
  sources: [
    { kind: 'photo', id: 'kitchen', role: 'base', status: 'current' },
    { kind: 'generated', id: render.id, role: 'geometry', status: 'current' },
  ],
});
const images = [geometry, render, cleanup];
const ids = (list: { id: string }[]) => list.map((i) => i.id.slice(-1));

describe('generated images in the library', () => {
  it('shows every generated image without a filter', () => {
    expect(ids(filterGenerated(images, photos, NO_FILTERS))).toEqual(['3', '2', '1']);
  });

  it('"only photos" hides them and "only generated" hides the photos', () => {
    expect(filterGenerated(images, photos, { ...NO_FILTERS, ai: 'none' })).toEqual([]);
    expect(filterPhotos(photos, { ...NO_FILTERS, ai: 'none' })).toHaveLength(2);
    expect(filterPhotos(photos, { ...NO_FILTERS, ai: 'only' })).toEqual([]);
    expect(filterGenerated(images, photos, { ...NO_FILTERS, ai: 'only' })).toHaveLength(3);
  });

  it('filters by kind', () => {
    expect(ids(filterGenerated(images, photos, { ...NO_FILTERS, kind: 'geometry' }))).toEqual([
      '3',
    ]);
  });

  it('follows a photo filter through its source photos; a render of the model alone drops out', () => {
    expect(
      ids(filterGenerated(images, photos, { ...NO_FILTERS, room: 'souterrain-kitchen' })),
    ).toEqual(['3']);
    expect(ids(filterGenerated(images, photos, { ...NO_FILTERS, tag: 'wall' }))).toEqual(['1']);
  });

  it('lists the images made from a photo', () => {
    expect(ids(generatedFrom(images, 'kitchen'))).toEqual(['3']);
    expect(generatedFrom(images, 'garden')).toEqual([]);
  });

  it('labels an image by who made it, its kind and its status', () => {
    expect(generatedLabel(cleanup)).toBe('AI generated · Cleanup · pending');
    expect(generatedLabel(geometry)).toBe('AI generated · Geometry · approved');
    expect(generatedLabel(render)).toBe('Rendered from the model · Model render · pending');
  });
});
