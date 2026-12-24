import { Box3, BufferAttribute, BufferGeometry, Matrix4, Vector3 } from 'three';
import { customTextureKey } from '@my-home/shared';
import { materialKey, type DrawGroup, type Matrix } from '../builder/drawList';
import type { Batch } from './batches';

export interface PlacedBatch {
  batch: Batch;
  matrix: Matrix;
}

export const mergeable = (batch: Pick<Batch, 'material'>): boolean =>
  batch.material?.transparent !== true && batch.material?.depthWrite !== false;

export const materialBatchKey = (batch: Batch): string =>
  [
    batch.finish,
    materialKey(batch.material),
    batch.castShadow ? 'c' : '-',
    batch.receiveShadow ? 'r' : '-',
    ...(batch.texture ? [customTextureKey(batch.texture)] : []),
  ].join('|');

export const MERGED_MESH = { cover: false } as const;
export const MERGED_PIECE = { cover: true } as const;

const MERGED: DrawGroup = { kind: 'placement', id: '' };

const scratch = new Vector3();
const world = new Matrix4();
const turned = new Box3();

function mergePlaced(placed: readonly PlacedBatch[], textured: boolean): BufferGeometry {
  const sources = placed.flatMap(({ batch: { geometry }, matrix }) => {
    const index = geometry.getIndex();
    return index ? [{ geometry, index, matrix }] : [];
  });
  const vertices = sources.reduce((n, s) => n + s.geometry.getAttribute('position').count, 0);
  const indices = sources.reduce((n, s) => n + s.index.count, 0);
  const position = new BufferAttribute(new Float32Array(vertices * 3), 3);
  const normal = new BufferAttribute(new Float32Array(vertices * 3), 3);
  const color = new BufferAttribute(new Float32Array(vertices * 3), 3);
  const uv = textured ? new BufferAttribute(new Float32Array(vertices * 2), 2) : undefined;
  const index = new BufferAttribute(
    vertices > 65535 ? new Uint32Array(indices) : new Uint16Array(indices),
    1,
  );
  const bounds = new Box3();
  let v = 0;
  let i = 0;
  for (const source of sources) {
    const from = source.geometry.getAttribute('position');
    const normals = source.geometry.getAttribute('normal');
    world.fromArray(source.matrix);
    if (!source.geometry.boundingBox) source.geometry.computeBoundingBox();
    if (source.geometry.boundingBox)
      bounds.union(turned.copy(source.geometry.boundingBox).applyMatrix4(world));
    for (let k = 0; k < from.count; k++) {
      scratch.fromBufferAttribute(from, k).applyMatrix4(world);
      position.setXYZ(v + k, scratch.x, scratch.y, scratch.z);
      scratch.fromBufferAttribute(normals, k).transformDirection(world);
      normal.setXYZ(v + k, scratch.x, scratch.y, scratch.z);
    }
    color.set(source.geometry.getAttribute('color').array, v * 3);
    uv?.set(source.geometry.getAttribute('uv').array, v * 2);
    for (let k = 0; k < source.index.count; k++) index.setX(i++, source.index.getX(k) + v);
    v += from.count;
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', position);
  geometry.setAttribute('normal', normal);
  geometry.setAttribute('color', color);
  if (uv) geometry.setAttribute('uv', uv);
  geometry.setIndex(index);
  geometry.boundingBox = bounds;
  return geometry;
}

const sameMatrix = (a: Matrix, b: Matrix) => a.every((value, k) => value === b[k]);

const same = (a: readonly PlacedBatch[], b: readonly PlacedBatch[]) =>
  a.length === b.length &&
  a.every((p, n) => {
    const other = b[n];
    return other !== undefined && p.batch === other.batch && sameMatrix(p.matrix, other.matrix);
  });

export interface FurnitureMerger {
  of(placed: readonly PlacedBatch[]): readonly Batch[];
  sweep(): void;
  dispose(): void;
}

export function furnitureMerger(): FurnitureMerger {
  let kept = new Map<string, { placed: readonly PlacedBatch[]; batch: Batch }>();
  const merge = (key: string, first: Batch, placed: readonly PlacedBatch[]): Batch => ({
    key: `merged|${key}`,
    group: MERGED,
    finish: first.finish,
    ...(first.texture && { texture: first.texture }),
    material: first.material,
    castShadow: first.castShadow,
    receiveShadow: first.receiveShadow,
    geometry: mergePlaced(placed, first.geometry.hasAttribute('uv')),
    items: placed.reduce((n, p) => n + p.batch.items, 0),
    triangles: placed.reduce((n, p) => n + p.batch.triangles, 0),
  });
  let last: readonly Batch[] = [];
  const retired: BufferGeometry[] = [];
  const sweep = () => {
    for (const geometry of retired.splice(0)) geometry.dispose();
  };
  return {
    of(placed) {
      const byKey = new Map<string, PlacedBatch[]>();
      for (const p of placed) {
        if (!mergeable(p.batch)) continue;
        const key = materialBatchKey(p.batch);
        const list = byKey.get(key);
        if (list) list.push(p);
        else byKey.set(key, [p]);
      }
      const next: typeof kept = new Map();
      for (const [key, list] of byKey) {
        const old = kept.get(key);
        if (old && same(old.placed, list)) {
          next.set(key, old);
          continue;
        }
        const [first] = list;
        if (first) next.set(key, { placed: list, batch: merge(key, first.batch, list) });
      }
      for (const [key, old] of kept) if (next.get(key) !== old) retired.push(old.batch.geometry);
      kept = next;
      const batches = [...next.values()].map((entry) => entry.batch);
      if (batches.length !== last.length || batches.some((b, n) => b !== last[n])) last = batches;
      return last;
    },
    sweep,
    dispose() {
      sweep();
      for (const { batch } of kept.values()) batch.geometry.dispose();
    },
  };
}
