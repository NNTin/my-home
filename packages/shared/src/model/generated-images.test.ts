import { describe, expect, it } from 'vitest';
import {
  GeneratedImage,
  ListGeneratedImagesQuery,
  UpdateGeneratedImageBody,
} from './generated-images';

const image = {
  id: 'ai-00000000-0000-4000-8000-000000000001',
  homeId: 'mock-home',
  kind: 'cleanup',
  version: 1,
  generator: 'codex',
  prompt: '',
  template: null,
  model: null,
  generatorVersion: null,
  params: {},
  actor: 'agent',
  actorName: null,
  note: '',
  tags: [],
  supersedesId: null,
  sources: [],
  subjects: [],
  image: { contentType: 'image/webp', width: 1, height: 1, byteSize: 1 },
  thumbnail: { contentType: 'image/webp', width: 1, height: 1, byteSize: 1 },
  sha256: 'abc',
  createdAt: '2026-03-05T10:00:00.000Z',
  updatedAt: '2026-03-05T10:00:00.000Z',
  deletedAt: null,
  purgeAt: null,
};

describe('a generated image', () => {
  it('pairs a model render with my-home and every other kind with codex', () => {
    expect(GeneratedImage.safeParse(image).success).toBe(true);
    expect(
      GeneratedImage.safeParse({ ...image, kind: 'model-render', generator: 'my-home' }).success,
    ).toBe(true);
    expect(
      GeneratedImage.safeParse({ ...image, kind: 'model-render', generator: 'codex' }).success,
    ).toBe(false);
    expect(GeneratedImage.safeParse({ ...image, generator: 'my-home' }).success).toBe(false);
    expect(GeneratedImage.safeParse({ ...image, version: 0 }).success).toBe(false);
  });

  it('parses an artwork made by codex', () => {
    expect(
      GeneratedImage.safeParse({
        ...image,
        kind: 'artwork',
        template: 'artwork@1',
        params: { size: { width: 0.5, height: 0.7 } },
      }).success,
    ).toBe(true);
    expect(
      GeneratedImage.safeParse({ ...image, kind: 'artwork', generator: 'my-home' }).success,
    ).toBe(false);
  });

  it('needs the version it was read at to be changed', () => {
    expect(UpdateGeneratedImageBody.safeParse({ note: 'a' }).success).toBe(false);
    expect(UpdateGeneratedImageBody.safeParse({ version: 3, note: 'a' }).success).toBe(true);
  });

  it('has no approval: a body that sets a status is refused', () => {
    expect(UpdateGeneratedImageBody.safeParse({ version: 3, status: 'approved' }).success).toBe(
      false,
    );
    expect(ListGeneratedImagesQuery.safeParse({ status: 'approved' }).data).not.toHaveProperty(
      'status',
    );
  });
});
