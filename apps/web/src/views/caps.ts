import { CUT_FINISH, TERRAIN_FINISH } from '@my-home/shared';
import {
  Box3,
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  KeepStencilOp,
  Matrix4,
  NotEqualStencilFunc,
  Vector3,
  ZeroStencilOp,
  type MeshStandardMaterial,
} from 'three';
import type { HomeScene } from '../builder/buildHome';
import type { Vec3 } from '../geom/types';
import {
  groupKey,
  partItems,
  scenePieceDraws,
  shellItems,
  transform,
  wallSolidItems,
  type DrawGroup,
  type DrawItem,
  type PlacementDraw,
} from '../builder/drawList';
import { shapeGeometry } from '../scene/batches';
import { shareSurface } from '../finishes/surface';

export type CapKind = 'soil' | 'dark';
export const CAP_FINISH: Record<CapKind, string> = {
  soil: TERRAIN_FINISH.finish,
  dark: CUT_FINISH.finish,
};

export function capMaterial(source: MeshStandardMaterial): MeshStandardMaterial {
  const material = source.clone();
  shareSurface(source, material);
  material.side = DoubleSide;
  material.clippingPlanes = null;
  material.stencilWrite = true;
  material.stencilFunc = NotEqualStencilFunc;
  material.stencilRef = 0;
  material.stencilFail = KeepStencilOp;
  material.stencilZFail = ZeroStencilOp;
  material.stencilZPass = ZeroStencilOp;
  return material;
}

export function syncCap(from: MeshStandardMaterial, to: MeshStandardMaterial): void {
  to.map = from.map;
  to.normalMap = from.normalMap;
  to.roughnessMap = from.roughnessMap;
  to.envMap = from.envMap;
  to.envMapIntensity = from.envMapIntensity;
}

export interface CapSolids {
  key: string;
  cap: CapKind;
  group?: DrawGroup;
  geometry: BufferGeometry;
  items: number;
}

export const capped = (item: DrawItem): boolean => item.closed && !item.material?.transparent;

const matrix = new Matrix4();
const box = new Box3();
const middle = new Vector3();
const size = new Vector3();

export const CAP_OVERLAP = 0.0015;

function grow(g: BufferGeometry): BufferGeometry {
  g.computeBoundingBox();
  box.copy(g.boundingBox!).getCenter(middle);
  box.getSize(size);
  const factor = (extent: number) => (extent > 0 ? 1 + (2 * CAP_OVERLAP) / extent : 1);
  return g
    .translate(-middle.x, -middle.y, -middle.z)
    .scale(factor(size.x), factor(size.y), factor(size.z))
    .translate(middle.x, middle.y, middle.z);
}

function mergePositions(items: readonly DrawItem[]): BufferGeometry {
  const parts = items.map((item) => {
    const g = shapeGeometry(item.shape);
    const flat = g.index ? g.toNonIndexed() : g;
    if (flat !== g) g.dispose();
    return grow(flat).applyMatrix4(matrix.fromArray(item.matrix));
  });
  const count = parts.reduce((n, g) => n + g.getAttribute('position').count, 0);
  const position = new Float32Array(count * 3);
  let at = 0;
  for (const g of parts) {
    position.set(g.getAttribute('position').array, at);
    at += g.getAttribute('position').count * 3;
    g.dispose();
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(position, 3));
  return geometry;
}

export function capSolids(items: readonly DrawItem[]): CapSolids[] {
  const byKey = new Map<string, { cap: CapKind; group?: DrawGroup; items: DrawItem[] }>();
  for (const item of items.filter(capped)) {
    const cap: CapKind = item.finish === CAP_FINISH.soil ? 'soil' : 'dark';
    const always = item.group.kind === 'structure' || item.group.kind === 'placement';
    const key = `${cap}|${always ? item.group.kind : groupKey(item.group)}`;
    const found = byKey.get(key);
    if (found) found.items.push(item);
    else byKey.set(key, { cap, ...(!always && { group: item.group }), items: [item] });
  }
  return [...byKey].map(([key, { cap, group, items: list }]) => ({
    key,
    cap,
    ...(group && { group }),
    geometry: mergePositions(list),
    items: list.length,
  }));
}

export function homeItems(scene: HomeScene): DrawItem[] {
  return [
    ...shellItems(scene),
    ...wallSolidItems(scene),
    ...scenePieceDraws(scene).flatMap((p) =>
      partItems(p.parts, p.id, p.group, transform(p.position, p.rotationY, p.rotationX)),
    ),
  ];
}

export const furnitureItems = (placements: readonly PlacementDraw[]): DrawItem[] =>
  placements.flatMap((p) =>
    partItems(p.parts, p.id, { kind: 'placement', id: p.id }, transform(p.position, p.rotationY)),
  );

export function capQuad(
  plane: { normal: Vec3; constant: number },
  bounds: { min: Vec3; max: Vec3 },
  color: Vec3,
): BufferGeometry {
  const [nx, , nz] = plane.normal;
  const across: Vec3 = [-nz, 0, nx];
  const middle: Vec3 = [
    (bounds.min[0] + bounds.max[0]) / 2,
    0,
    (bounds.min[2] + bounds.max[2]) / 2,
  ];
  const off = nx * middle[0] + nz * middle[2] + plane.constant;
  const [cx, cz] = [middle[0] - nx * off, middle[2] - nz * off];
  const half = Math.hypot(bounds.max[0] - bounds.min[0], bounds.max[2] - bounds.min[2]) / 2 + 2;
  const [low, high] = [bounds.min[1] - 2, bounds.max[1] + 2];
  const corners = [
    [-half, low],
    [half, low],
    [half, high],
    [-half, high],
  ] as const;
  const position = new Float32Array(12);
  const normal = new Float32Array(12);
  const colors = new Float32Array(12);
  const uv = new Float32Array(8);
  corners.forEach(([a, y], i) => {
    position.set([cx + across[0] * a, y, cz + across[2] * a], i * 3);
    normal.set([-nx, 0, -nz], i * 3);
    colors.set(color, i * 3);
    uv.set([a, y], i * 2);
  });
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(position, 3));
  geometry.setAttribute('normal', new BufferAttribute(normal, 3));
  geometry.setAttribute('color', new BufferAttribute(colors, 3));
  geometry.setAttribute('uv', new BufferAttribute(uv, 2));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  return geometry;
}
