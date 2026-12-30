import { GeneratedImageKind, RoomId } from '@my-home/shared';
import { describe, expect, it } from 'vitest';
import { testGeneratedImage, testPhoto } from '../test/fixtures';
import { filterPhotos, NO_FILTERS, type ImageChoice } from './filters';
import { filterGenerated, generatedFrom, generatedLabel, modelRenderOf } from './generated';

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

  it('"only photos" hides them, "only generated" shows the AI images and "only model renders" the renders', () => {
    expect(filterGenerated(images, photos, { ...NO_FILTERS, ai: 'none' })).toEqual([]);
    expect(filterPhotos(photos, { ...NO_FILTERS, ai: 'none' })).toHaveLength(2);
    expect(filterPhotos(photos, { ...NO_FILTERS, ai: 'ai' })).toEqual([]);
    expect(filterPhotos(photos, { ...NO_FILTERS, ai: 'renders' })).toEqual([]);
    expect(ids(filterGenerated(images, photos, { ...NO_FILTERS, ai: 'ai' }))).toEqual(['3', '1']);
    expect(ids(filterGenerated(images, photos, { ...NO_FILTERS, ai: 'renders' }))).toEqual(['2']);
  });

  describe('which option shows each kind the store knows', () => {
    const SHOWN_BY: Record<GeneratedImageKind, ImageChoice[]> = {
      cleanup: ['', 'ai'],
      perspective: ['', 'ai'],
      texture: ['', 'ai'],
      geometry: ['', 'ai'],
      restyle: ['', 'ai'],
      artwork: ['', 'ai'],
      'model-render': ['', 'renders'],
    };
    const CHOICES: ImageChoice[] = ['', 'ai', 'renders', 'none'];

    it('names every kind', () => {
      expect(Object.keys(SHOWN_BY).sort()).toEqual([...GeneratedImageKind.options].sort());
    });

    it.each(GeneratedImageKind.options)('%s', (kind) => {
      const image = testGeneratedImage({
        kind,
        generator: kind === 'model-render' ? 'my-home' : 'codex',
        sources: [],
      });
      const shownBy = CHOICES.filter(
        (ai) => filterGenerated([image], [], { ...NO_FILTERS, ai }).length > 0,
      );
      expect(shownBy).toEqual(SHOWN_BY[kind]);
    });

    it('photos show only with "photos and generated images" and "only photos"', () => {
      expect(CHOICES.filter((ai) => filterPhotos(photos, { ...NO_FILTERS, ai }).length)).toEqual([
        '',
        'none',
      ]);
    });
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

  describe('the model render of a photo', () => {
    const shot = (id: string, overrides: Parameters<typeof testGeneratedImage>[0] = {}) =>
      testGeneratedImage({
        id: `ai-00000000-0000-4000-8000-00000000001${id}`,
        kind: 'model-render',
        generator: 'my-home',
        status: 'approved',
        sources: [],
        params: { photoId: 'hallway', pose: hallway.pose, commit: 'abc1234def' },
        ...overrides,
      });

    it('is the newest render that names the photo, with its commit', () => {
      const older = shot('1', { createdAt: '2026-03-05T10:00:00.000Z' });
      const newer = shot('2', { createdAt: '2026-03-06T10:00:00.000Z' });
      expect(modelRenderOf([older, newer, cleanup], hallway)).toEqual({
        image: newer,
        current: true,
        commit: 'abc1234def',
      });
      expect(modelRenderOf([older, newer], kitchen)).toBeUndefined();
      expect(modelRenderOf([cleanup, render], hallway)).toBeUndefined();
    });

    it('leaves out a render in the trash and a rejected one', () => {
      const trashed = shot('1', { deletedAt: '2026-03-07T10:00:00.000Z' });
      const rejected = shot('2', { status: 'rejected' });
      expect(modelRenderOf([trashed, rejected], hallway)).toBeUndefined();
    });

    it('says when the photo has moved since the render', () => {
      const moved = { ...hallway, pose: { ...hallway.pose, yaw: hallway.pose.yaw + 0.1 } };
      expect(modelRenderOf([shot('1')], moved)?.current).toBe(false);
      expect(modelRenderOf([shot('1', { params: { photoId: 'hallway' } })], hallway)).toMatchObject(
        { current: false, commit: undefined },
      );
    });
  });
});
