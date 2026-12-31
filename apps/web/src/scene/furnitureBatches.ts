import { Box3, BufferAttribute, BufferGeometry, Matrix4 } from 'three';
import { customTextureKey } from '@my-home/shared';
import type { DrawGroup, Matrix } from '../builder/drawList';
import { materialKey } from '../builder/materialKey';
import type { Batch } from './batches';
import { at } from './rawShapes';
import { castsPrefix } from '../graphics/shadowLayer';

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

const turned = new Box3();
const world = new Matrix4();

function place(
  from: ArrayLike<number>,
  normals: ArrayLike<number>,
  position: Float32Array,
  normal: Float32Array,
  start: number,
  matrix: Matrix,
) {
  const [e0, e1, e2, e3, e4, e5, e6, e7, e8, e9, e10, e11, e12, e13, e14, e15] =
    world.fromArray(matrix).elements;
  for (let k = 0, to = start * 3; k < from.length; k += 3, to += 3) {
    const x = at(from, k);
    const y = at(from, k + 1);
    const z = at(from, k + 2);
    const w = 1 / (e3 * x + e7 * y + e11 * z + e15);
    position[to] = (e0 * x + e4 * y + e8 * z + e12) * w;
    position[to + 1] = (e1 * x + e5 * y + e9 * z + e13) * w;
    position[to + 2] = (e2 * x + e6 * y + e10 * z + e14) * w;
    const a = at(normals, k);
    const b = at(normals, k + 1);
    const c = at(normals, k + 2);
    const nx = e0 * a + e4 * b + e8 * c;
    const ny = e1 * a + e5 * b + e9 * c;
    const nz = e2 * a + e6 * b + e10 * c;
    const scale = 1 / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1);
    normal[to] = nx * scale;
    normal[to + 1] = ny * scale;
    normal[to + 2] = nz * scale;
  }
}

function mergePlaced(placed: readonly PlacedBatch[], textured: boolean): BufferGeometry {
  const sources = placed.flatMap(({ batch: { geometry }, matrix }) => {
    const index = geometry.getIndex();
    return index ? [{ geometry, index: index.array, matrix }] : [];
  });
  const vertices = sources.reduce((n, s) => n + s.geometry.getAttribute('position').count, 0);
  const indices = sources.reduce((n, s) => n + s.index.length, 0);
  const position = new Float32Array(vertices * 3);
  const normal = new Float32Array(vertices * 3);
  const color = new Float32Array(vertices * 3);
  const uv = textured ? new Float32Array(vertices * 2) : undefined;
  const index = vertices > 65535 ? new Uint32Array(indices) : new Uint16Array(indices);
  const bounds = new Box3();
  let v = 0;
  let i = 0;
  for (const source of sources) {
    const from = source.geometry.getAttribute('position');
    if (!source.geometry.boundingBox) source.geometry.computeBoundingBox();
    if (source.geometry.boundingBox) {
      world.fromArray(source.matrix);
      bounds.union(turned.copy(source.geometry.boundingBox).applyMatrix4(world));
    }
    place(
      from.array,
      source.geometry.getAttribute('normal').array,
      position,
      normal,
      v,
      source.matrix,
    );
    color.set(source.geometry.getAttribute('color').array, v * 3);
    uv?.set(source.geometry.getAttribute('uv').array, v * 2);
    for (let k = 0; k < source.index.length; k++) index[i++] = at(source.index, k) + v;
    v += from.count;
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(position, 3));
  geometry.setAttribute('normal', new BufferAttribute(normal, 3));
  geometry.setAttribute('color', new BufferAttribute(color, 3));
  if (uv) geometry.setAttribute('uv', new BufferAttribute(uv, 2));
  geometry.setIndex(new BufferAttribute(index, 1));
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

const castsNothing = (p: PlacedBatch) => (p.batch.shadowCount === 0 ? 1 : 0);
const castingFirst = (a: PlacedBatch, b: PlacedBatch) => castsNothing(a) - castsNothing(b);

function shadowPrefix(placed: readonly PlacedBatch[]): { shadowCount?: number } {
  if (!placed.some((p) => p.batch.shadowCount !== undefined)) return {};
  return {
    shadowCount: placed.reduce(
      (n, { batch }) => n + (batch.shadowCount ?? batch.geometry.getIndex()?.count ?? 0),
      0,
    ),
  };
}

export interface FurnitureMerger {
  of(placed: readonly PlacedBatch[]): readonly Batch[];
  sweep(): void;
  dispose(): void;
}

export function furnitureMerger(): FurnitureMerger {
  let kept = new Map<string, { placed: readonly PlacedBatch[]; batch: Batch }>();
  const merge = (key: string, first: Batch, placed: readonly PlacedBatch[]): Batch => {
    const prefix = shadowPrefix(placed);
    const geometry = mergePlaced(placed, first.geometry.hasAttribute('uv'));
    if (prefix.shadowCount !== undefined) castsPrefix(geometry, prefix.shadowCount);
    return {
      ...prefix,
      key: `merged|${key}`,
      group: MERGED,
      finish: first.finish,
      ...(first.texture && { texture: first.texture }),
      material: first.material,
      castShadow: first.castShadow,
      receiveShadow: first.receiveShadow,
      geometry,
      items: placed.reduce((n, p) => n + p.batch.items, 0),
      triangles: placed.reduce((n, p) => n + p.batch.triangles, 0),
    };
  };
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
      for (const list of byKey.values()) list.sort(castingFirst);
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
