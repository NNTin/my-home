import type { Part, PartMaterial } from '../catalog/types';
import { IDENTITY, partItems, type DrawGroup } from '../builder/drawList';
import { batches, type Batch } from './batches';
import { prefixHooks, SHADOW_PROXY_LAYERS } from '../graphics/shadowLayer';

export const SHADOW_TRIANGLES = 2000;
export const PROXY_SHARE = 0.1;

export const isShadowProxy = (batch: Pick<Batch, 'material'>): boolean =>
  batch.material?.shadowProxy === true;

export const castingTriangles = (batches: readonly Batch[]): number =>
  batches.reduce((n, b) => n + (b.castShadow ? (b.shadowCount ?? b.triangles * 3) / 3 : 0), 0);

export const castsByProxy = (batches: readonly Batch[]): boolean =>
  castingTriangles(batches) > SHADOW_TRIANGLES;

export const shadowless = (batch: Batch): Batch =>
  batch.castShadow ? { ...batch, shadowCount: 0 } : batch;

export const shadowProps = (batch: Batch) => ({
  castShadow: batch.castShadow && batch.shadowCount !== 0,
  ...(isShadowProxy(batch) && { layers: SHADOW_PROXY_LAYERS }),
  ...prefixHooks,
});

const NO_GROUP: DrawGroup = { kind: 'placement', id: '' };

const PROXY: PartMaterial = { shadowProxy: true };

const proxyMade = new WeakMap<readonly Part[], Part[]>();

export function proxyParts(shadow: readonly Part[]): Part[] {
  let made = proxyMade.get(shadow);
  if (!made) {
    made = shadow
      .filter((part) => part.material?.castShadow !== false)
      .map((part) => ({ ...part, material: PROXY }));
    proxyMade.set(shadow, made);
  }
  return made;
}

export interface ShadowCaster {
  id: string;
  parts: readonly Part[];
  shadow?: readonly Part[] | undefined;
  loose?: boolean;
}

const triangles = (parts: readonly Part[]) =>
  castingTriangles(batches(partItems(parts, '', NO_GROUP, IDENTITY)));

export function shadowProblems({ id, parts, shadow, loose = false }: ShadowCaster): string[] {
  const own = triangles(parts);
  if (own <= SHADOW_TRIANGLES) return [];
  const above = `${id} casts ${own} triangles, above ${SHADOW_TRIANGLES}`;
  if (!shadow) return [`${above}: give its piece module a \`shadow\`, a low-poly copy that casts`];
  if (loose) return [`${above} and has loose parts, which cast by their own parts`];
  const proxy = triangles(proxyParts(shadow));
  if (proxy > own * PROXY_SHARE)
    return [`${id}'s shadow has ${proxy} triangles, above ${PROXY_SHARE * 100} % of its ${own}`];
  return [];
}
