import { describe, expect, it } from 'vitest';
import { moduleSource, PACKAGED, PINNED, type ObjectModelName } from './object-models-plugin';

describe('the object models of the build', () => {
  it('pins every fetched file to one address at a fixed version and one SHA-256', () => {
    for (const { url, sha256 } of Object.values(PINNED)) {
      expect(url).toMatch(
        /^https:\/\/(storage\.googleapis\.com\/mediapipe-models\/.+\/\d+\/|huggingface\.co\/onnx-community\/EdgeTAM-ONNX\/resolve\/[0-9a-f]{40}\/)/,
      );
      expect(url).not.toContain('/latest/');
      expect(sha256).toMatch(/^[0-9a-f]{64}$/);
    }
    expect(new Set(Object.values(PINNED).map(({ sha256 }) => sha256)).size).toBe(
      Object.keys(PINNED).length,
    );
  });

  it('gives every file an asset name of its own', () => {
    const assets = [...Object.values(PINNED), ...Object.values(PACKAGED)].map(
      ({ asset, ext }) => `${asset}${ext}`,
    );
    expect(new Set(assets).size).toBe(assets.length);
  });

  it('names every file to the page', () => {
    const names = [...Object.keys(PINNED), ...Object.keys(PACKAGED)] as ObjectModelName[];
    const source = moduleSource(names.map((name) => [name, `/assets/${name}`]));
    expect(source.startsWith('export default {')).toBe(true);
    const listed = JSON.parse(source.slice('export default '.length, -1)) as Record<string, string>;
    expect(Object.keys(listed).sort()).toEqual([...names].sort());
    expect(listed.detector).toBe('/assets/detector');
  });
});
