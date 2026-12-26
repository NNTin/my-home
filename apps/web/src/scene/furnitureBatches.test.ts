import { Matrix4, Vector3 } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { transform } from '../builder/drawList';
import { box } from '../catalog/parts';
import { furnitureMerger, mergeable } from './furnitureBatches';
import { partBatches } from './PartsMesh';

const body = partBatches([box([0, 0.25, 0], [1, 0.5, 2], '#888888', 'body')]);
const shelf = partBatches([
  box([0, 0.5, 0], [0.8, 1, 0.3], '#664422', 'frame'),
  box([0, 1.05, 0], [0.8, 0.1, 0.3], '#224466', 'body'),
]);
const pane = partBatches([
  box([0, 1, 0], [1, 2, 0.01], '#ffffff', 'glass', { transparent: true, opacity: 0.3 }),
]);

const placed = (batches: typeof body, x: number, turn = 0) =>
  batches.map((batch) => ({ batch, matrix: transform([x, 0, 0], turn) }));

const bounds = (geometry: (typeof body)[number]['geometry']) => {
  geometry.computeBoundingBox();
  const box3 = geometry.boundingBox;
  if (!box3) throw new Error('no bounds');
  return [box3.min.toArray(), box3.max.toArray()];
};

describe('the furniture merger', () => {
  it('draws pieces of one material as one mesh, each where its piece stands', () => {
    const [merged, ...rest] = furnitureMerger().of([...placed(body, 0), ...placed(shelf, 5)]);
    expect(rest).toHaveLength(0);
    expect(merged?.items).toBe(3);
    expect(merged?.triangles).toBe(36);
    expect(merged?.geometry.getIndex()?.count).toBe(108);
    if (!merged) throw new Error('nothing merged');
    const [min, max] = bounds(merged.geometry);
    expect(min).toEqual([-0.5, 0, -1]);
    expect(max?.[0]).toBeCloseTo(5.4);
    expect(max?.[1]).toBeCloseTo(1.1);
  });

  it('turns a piece and its normals with its rotation, and keeps its colours', () => {
    const [merged] = furnitureMerger().of(placed(body, 2, Math.PI / 2));
    if (!merged) throw new Error('nothing merged');
    const [min, max] = bounds(merged.geometry);
    expect(min?.map((n) => +n.toFixed(4))).toEqual([1, 0, -0.5]);
    expect(max?.map((n) => +n.toFixed(4))).toEqual([3, 0.5, 0.5]);
    const own = body[0]?.geometry;
    if (!own) throw new Error('no batch');
    const normal = new Vector3().fromBufferAttribute(merged.geometry.getAttribute('normal'), 0);
    const before = new Vector3().fromBufferAttribute(own.getAttribute('normal'), 0);
    expect(normal.toArray().map((n) => +n.toFixed(4))).toEqual(
      before
        .applyAxisAngle(new Vector3(0, 1, 0), Math.PI / 2)
        .toArray()
        .map((n) => +n.toFixed(4)),
    );
    expect([...merged.geometry.getAttribute('color').array]).toEqual([
      ...own.getAttribute('color').array,
    ]);
  });

  it('holds the bytes three.js would write for each vertex and normal', () => {
    const all = [...placed(body, 1.3, 0.7), ...placed(shelf, -2.1, 2.9)];
    const [merged] = furnitureMerger().of(all);
    if (!merged) throw new Error('nothing merged');
    const position: number[] = [];
    const normal: number[] = [];
    const point = new Vector3();
    for (const { batch, matrix } of all) {
      const world = new Matrix4().fromArray(matrix);
      const from = batch.geometry.getAttribute('position');
      for (let k = 0; k < from.count; k++) {
        position.push(...point.fromBufferAttribute(from, k).applyMatrix4(world).toArray());
        const turned = point.fromBufferAttribute(batch.geometry.getAttribute('normal'), k);
        normal.push(...turned.transformDirection(world).toArray());
      }
    }
    expect(merged.geometry.getAttribute('position').array).toEqual(Float32Array.from(position));
    expect(merged.geometry.getAttribute('normal').array).toEqual(Float32Array.from(normal));
  });

  it('is bounded by its pieces\u2019 turned boxes, as the sun\u2019s shadow was fitted to them', () => {
    const [merged] = furnitureMerger().of(placed(body, 2, Math.PI / 4));
    const reach = (1 + 2) / 2 / Math.SQRT2;
    expect(merged?.geometry.boundingBox?.min.x).toBeCloseTo(2 - reach);
    expect(merged?.geometry.boundingBox?.max.z).toBeCloseTo(reach);
    expect(merged?.geometry.boundingBox?.max.y).toBeCloseTo(0.5);
  });

  it('leaves a translucent batch to its piece, so glass keeps its order', () => {
    expect(pane.map(mergeable)).toEqual([false]);
    expect(furnitureMerger().of(placed(pane, 0))).toHaveLength(0);
  });

  it('keeps a merged mesh while its pieces stand still, and rebuilds only what a change touches', () => {
    const merger = furnitureMerger();
    const lacquer = partBatches([
      box([0, 0.2, 0], [1, 0.4, 0.6], '#888888', 'body', { metalness: 0.4 }),
    ]);
    const first = merger.of([...placed(body, 0), ...placed(lacquer, 3)]);
    expect(first).toHaveLength(2);
    expect(merger.of([...placed(body, 0), ...placed(lacquer, 3)])).toBe(first);
    const moved = merger.of([...placed(body, 0), ...placed(lacquer, 4)]);
    expect(moved[0]).toBe(first[0]);
    expect(moved[1]).not.toBe(first[1]);
    const disposed = vi.fn();
    first[1]?.geometry.addEventListener('dispose', disposed);
    expect(disposed).not.toHaveBeenCalled();
    merger.sweep();
    expect(disposed).toHaveBeenCalledTimes(1);
  });
});
