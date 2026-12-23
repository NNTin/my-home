import type { CreateGeneratedImageMeta } from '@my-home/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { testGeneratedImage } from '../test/fixtures';
import { ApiRequestError, generatedImagesApi } from './index';

const stored = testGeneratedImage({ kind: 'model-render', generator: 'my-home', sources: [] });
const meta: CreateGeneratedImageMeta = {
  kind: 'model-render',
  generator: 'my-home',
  sources: [{ kind: 'photo', id: 'photo-1', role: 'reference' }],
  params: { photoId: 'photo-1', viewport: '1440x1080', commit: 'abc1234' },
};
const image = new Blob(['bytes'], { type: 'image/jpeg' });

describe('generatedImagesApi.upload', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('posts the meta and the image as multipart form data', async () => {
    const asked = vi.fn<typeof fetch>(async () => Response.json(stored, { status: 201 }));
    vi.stubGlobal('fetch', asked);
    await expect(generatedImagesApi.upload('mock-home', meta, image)).resolves.toEqual(stored);
    const [url, init] = asked.mock.calls[0] ?? [];
    expect(url).toBe('/api/homes/mock-home/generated-images');
    expect(init?.method).toBe('POST');
    expect(init?.headers).toBeUndefined();
    const form = init?.body;
    if (!(form instanceof FormData)) throw new Error('the upload is not form data');
    expect(JSON.parse(String(form.get('meta')))).toMatchObject(meta);
    const sent = form.get('image');
    expect(sent instanceof Blob && sent.size).toBe(5);
  });

  it('sends nothing for a meta the api would refuse', () => {
    const asked = vi.fn<typeof fetch>();
    vi.stubGlobal('fetch', asked);
    expect(() =>
      generatedImagesApi.upload('mock-home', { ...meta, generator: 'codex' }, image),
    ).toThrow(/A model render is made by/);
    expect(asked).not.toHaveBeenCalled();
  });

  it('rejects with the message of the api', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json(
          {
            statusCode: 400,
            error: 'invalid',
            message: 'Source photo "photo-1" is not in this home',
          },
          { status: 400 },
        ),
      ),
    );
    const failed = generatedImagesApi.upload('mock-home', meta, image);
    await expect(failed).rejects.toBeInstanceOf(ApiRequestError);
    await expect(failed).rejects.toThrow(/not in this home/);
  });
});
