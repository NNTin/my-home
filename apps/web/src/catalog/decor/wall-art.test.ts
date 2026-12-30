import { catalog, effectiveParams, furnitureSize } from '@my-home/shared';
import { describe, expect, it } from 'vitest';
import { partItems } from '../../builder/drawList';
import { batches, type Batch } from '../../scene/batches';
import { materialBatchKey } from '../../scene/furnitureBatches';
import { pieces } from '../registry';

const PRINT = 'ai-33333333-3333-4333-8333-333333333333';

function there<T>(value: T | undefined, what: string): T {
  if (value === undefined) throw new Error(`${what} is missing`);
  return value;
}
const group = { kind: 'placement', id: 'p' } as const;

function draw(overrides: Record<string, unknown> = {}) {
  const { values } = effectiveParams(there(catalog.get('decor.wall-art'), 'the type'), overrides);
  const size = furnitureSize(values);
  const ctx = { width: size.width, height: size.height, wallDepth: size.depth };
  return there(pieces.get('decor.wall-art'), 'the piece').parts(values, ctx);
}

function front(batch: Batch) {
  const position = batch.geometry.getAttribute('position');
  const normal = batch.geometry.getAttribute('normal');
  const uv = batch.geometry.getAttribute('uv');
  const points: { x: number; y: number; u: number; v: number }[] = [];
  for (let i = 0; i < position.count; i++) {
    if (normal.getZ(i) < 0.99) continue;
    points.push({ x: position.getX(i), y: position.getY(i), u: uv.getX(i), v: uv.getY(i) });
  }
  return points;
}

function textured(overrides: Record<string, unknown>) {
  const all = batches(partItems(draw(overrides), 'p', group));
  const shown = all.filter((batch) => batch.texture !== undefined);
  expect(shown).toHaveLength(1);
  return there(shown[0], 'the textured batch');
}

const span = (values: number[]) => [Math.min(...values), Math.max(...values)];

describe('a picture with an image from the store', () => {
  it('draws its colours without one, as before', () => {
    const parts = draw();
    expect(parts.every((part) => part.material?.texture === undefined && !part.uv)).toBe(true);
    expect(draw({ secondShare: 0.4 })).toHaveLength(3);
  });

  it('puts the image once on the picture inside the frame, upright and not mirrored', () => {
    const parts = draw({ textureImageId: PRINT, secondShare: 0.4 });
    expect(parts.map((part) => [part.role, part.material?.texture])).toEqual([
      ['frame', undefined],
      ['panel', { imageId: PRINT }],
    ]);
    const points = front(textured({ textureImageId: PRINT }));
    expect(points.length).toBeGreaterThan(0);
    for (const k of [0, 1]) {
      expect(
        span(points.map((p) => (k ? p.v : p.u))).map((n) => Math.round(n * 1e6) / 1e6 + 0),
      ).toEqual([0, 1]);
    }
    const right = points.reduce((a, b) => (b.x > a.x ? b : a));
    const top = points.reduce((a, b) => (b.y > a.y ? b : a));
    expect(right.u).toBeCloseTo(1, 6);
    expect(top.v).toBeCloseTo(1, 6);
  });

  it('covers the square of a round picture, framed or not', () => {
    for (const frame of ['thin', 'none']) {
      const points = front(textured({ textureImageId: PRINT, shape: 'round', frame }));
      expect(span(points.map((p) => p.u))[0]).toBeGreaterThanOrEqual(-1e-6);
      expect(span(points.map((p) => p.u))[1]).toBeLessThanOrEqual(1 + 1e-6);
      expect(span(points.map((p) => p.v))[1]).toBeCloseTo(1, 2);
    }
  });

  it('is batched by its image alone: a whole texture has no metres', () => {
    const batch = textured({ textureImageId: PRINT });
    expect(batch.texture).toEqual({ imageId: PRINT });
    expect(materialBatchKey(batch).split('|').at(-1)).toBe(PRINT);
  });
});
