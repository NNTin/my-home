import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { propertyConfig } from '../../test-fixtures/property';
import {
  GENERATED_IMAGE_MOVES,
  GeneratedImage,
  GeneratedImageStatus,
  generatedImageMove,
  UpdateGeneratedImageBody,
} from './generated-images';

const image = {
  id: 'ai-00000000-0000-4000-8000-000000000001',
  homeId: 'mock-home',
  kind: 'cleanup',
  status: 'pending',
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
    expect(UpdateGeneratedImageBody.safeParse({ status: 'approved' }).success).toBe(false);
    expect(UpdateGeneratedImageBody.safeParse({ version: 3, status: 'approved' }).success).toBe(
      true,
    );
  });
});

describe('the status moves', () => {
  const statuses = GeneratedImageStatus.options;
  const at = (status: GeneratedImageStatus, deletedAt: string | null = null) => ({
    status,
    deletedAt,
  });

  it('goes from pending to approved or rejected, and only back to pending from there', () => {
    expect(generatedImageMove(at('pending'), 'approved')).toBeNull();
    expect(generatedImageMove(at('pending'), 'rejected')).toBeNull();
    expect(generatedImageMove(at('approved'), 'pending')).toBeNull();
    expect(generatedImageMove(at('rejected'), 'pending')).toBeNull();
    expect(generatedImageMove(at('approved'), 'rejected')).toBe(
      'the image is approved and cannot become rejected: set it back to pending first',
    );
    expect(generatedImageMove(at('rejected'), 'approved')).toContain('back to pending');
  });

  it('moves nothing in the trash, and staying put is never a move', async () => {
    await fc.assert(
      fc.property(fc.constantFrom(...statuses), fc.constantFrom(...statuses), (from, to) => {
        const trashed = generatedImageMove(at(from, '2026-03-05T10:00:00.000Z'), to);
        const live = generatedImageMove(at(from), to);
        if (from === to) {
          expect(trashed).toBeNull();
          expect(live).toBeNull();
          return;
        }
        expect(trashed).toBe('the image is in the trash: restore it first');
        expect(live === null).toBe(GENERATED_IMAGE_MOVES[from].includes(to));
      }),
      propertyConfig('pure'),
    );
  });
});
