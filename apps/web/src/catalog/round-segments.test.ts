import { Box3, Vector3, type BufferGeometry } from 'three';
import { describe, expect, it } from 'vitest';
import { partShape } from '../builder/partShape';
import { shapeGeometry } from '../scene/batches';
import { partBatches } from '../scene/PartsMesh';
import { cylinder, lathe, roundedBox } from './parts';
import type { Part } from './types';

const geometryOf = (part: Part) => shapeGeometry(partShape(part).shape);
const triangles = (g: BufferGeometry) =>
  (g.index ? g.index.count : g.getAttribute('position').count) / 3;
const extent = (g: BufferGeometry) =>
  new Box3().setFromBufferAttribute(g.getAttribute('position') as never).getSize(new Vector3());

describe('the segments of small round parts', () => {
  it('a thin round part and a small rounding take fewer segments, drawn and merged alike', () => {
    const merged = (part: Part) => partBatches([part]).reduce((n, m) => n + m.triangles, 0);
    const rod = cylinder([0, 0, 0], 0.05, 0.4, '#112233', 'body');
    const post = cylinder([0, 0, 0], 0.06, 0.4, '#112233', 'body');
    expect([triangles(geometryOf(rod)), merged(rod)]).toEqual([48, 48]);
    expect([triangles(geometryOf(post)), merged(post)]).toEqual([96, 96]);
    const knob = lathe(
      [0, 0, 0],
      [
        [0, 0],
        [0.02, 0],
        [0.025, 0.02],
        [0, 0.03],
      ],
      '#112233',
      'body',
    );
    const pot = lathe(
      [0, 0, 0],
      [
        [0, 0],
        [0.1, 0],
        [0.12, 0.2],
        [0, 0.2],
      ],
      '#112233',
      'body',
    );
    expect(triangles(geometryOf(knob))).toBe(12 * 2 * 3);
    expect(triangles(geometryOf(pot))).toBe(24 * 2 * 3);
    const front = roundedBox([0, 0, 0], [0.5, 0.3, 0.02], 0.02, '#112233', 'body');
    const cushion = roundedBox([0, 0, 0], [0.5, 0.3, 0.4], 0.021, '#112233', 'body');
    expect(triangles(geometryOf(front))).toBe(6 * 2 * 3 ** 2);
    expect(triangles(geometryOf(cushion))).toBe(300);
    expect(
      extent(geometryOf(front))
        .toArray()
        .map((n) => +n.toFixed(6)),
    ).toEqual([0.5, 0.3, 0.02]);
  });
});
