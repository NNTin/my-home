import { deviceTextureFiles, finishes } from '@my-home/shared';
import { Texture } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { FinishTextures } from './textures';

const textured = finishes.finishes.filter(
  (finish) => finish.tileSize && deviceTextureFiles(finish, 'phone').length > 0,
);

function texturesFailing(folder: string) {
  return new FinishTextures(
    'phone',
    (url) =>
      url.includes(folder) ? Promise.reject(new Error('404')) : Promise.resolve(new Texture()),
    (path) => `/assets/${path}`,
    1000,
    undefined,
    () => true,
    [],
  );
}

describe('whether a finish has all its textures', () => {
  const [broken, whole] = textured;
  const folderOf = (id: string) => {
    const finish = finishes.get(id);
    return finish ? (deviceTextureFiles(finish, 'phone')[0]?.path.split('/')[0] ?? '') : '';
  };

  it('there are two textured finishes with files of their own', () => {
    expect(broken && whole && folderOf(broken.id) !== folderOf(whole.id)).toBe(true);
  });

  it('a finish whose file failed is incomplete, and stays so when asked again', async () => {
    const textures = texturesFailing(folderOf(broken?.id ?? ''));
    textures.request(broken?.id ?? '');
    await vi.waitFor(() => expect(textures.pending).toBe(0));
    expect(textures.complete(broken?.id ?? '')).toBe(false);
    textures.request(broken?.id ?? '');
    expect(textures.pending).toBe(0);
    expect(textures.complete(broken?.id ?? '')).toBe(false);
  });

  it('another finish is complete although one failed before it', async () => {
    const textures = texturesFailing(folderOf(broken?.id ?? ''));
    textures.request(broken?.id ?? '');
    textures.request(whole?.id ?? '');
    await vi.waitFor(() => expect(textures.pending).toBe(0));
    expect(textures.counts().failed).toBeGreaterThan(0);
    expect(textures.complete(whole?.id ?? '')).toBe(true);
  });

  it('a finish is incomplete while its files are on their way', () => {
    const textures = new FinishTextures(
      'phone',
      () => new Promise(() => {}),
      (path) => `/assets/${path}`,
    );
    textures.request(whole?.id ?? '');
    expect(textures.complete(whole?.id ?? '')).toBe(false);
  });

  it('a finish without a texture is complete', () => {
    expect(new FinishTextures('phone').complete('no.such.finish')).toBe(true);
  });
});
