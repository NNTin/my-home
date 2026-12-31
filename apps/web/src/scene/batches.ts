import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CylinderGeometry,
  DoubleSide,
  ExtrudeGeometry,
  FrontSide,
  LatheGeometry,
  MeshStandardMaterial,
  Path,
  Shape,
  ShapeGeometry,
  ShapeUtils,
  Vector2,
  Vector3,
} from 'three';
import { finishes, type CustomTexture } from '@my-home/shared';
import { slopeY, type PlaneSlope } from '../builder/buildHome';
import type { UvFrame } from '../builder/types';
import type { Vec2, Vec3 } from '../geom/types';
import {
  batchKey,
  linearRgb,
  type DrawGroup,
  type DrawItem,
  type DrawMaterial,
} from '../builder/drawList';
import { materialKey } from '../builder/materialKey';
import type { DrawShape } from '../builder/partShape';
import { roundingSegments, segmentsAround } from '../builder/segments';
import { SECTION_PLANES } from '../finishes/planes';
import { glowOfMaterial, type Glow } from '../finishes/glow';
import { at, placeVertices, rawBox, rawCylinder, rawGeometry, type RawShape } from './rawShapes';

const toShape = (outline: Vec2[], holes: Vec2[][] = [], flipZ = false) => {
  const v = ([x, z]: Vec2) => new Vector2(x, flipZ ? -z : z);
  const shape = new Shape(outline.map(v));
  shape.holes.push(...holes.map((hole) => new Path(hole.map(v))));
  return shape;
};

function slopeVertices(
  geometry: BufferGeometry,
  slope: PlaneSlope,
  toPlan: (x: number, y: number) => Vec2,
  isFace: (z: number) => boolean,
  localZ: (y: number) => number,
) {
  const position = geometry.getAttribute('position');
  for (let i = 0; i < position.count; i++) {
    if (!isFace(position.getZ(i))) continue;
    position.setZ(i, localZ(slopeY(slope, toPlan(position.getX(i), position.getY(i)))));
  }
  position.needsUpdate = true;
  geometry.computeVertexNormals();
}

function polygonGeometry(outline: Vec3[], holes: Vec3[][]): BufferGeometry {
  const n = new Vector3();
  outline.forEach(([x, y, z], i) => {
    const [nx, ny, nz] = outline[(i + 1) % outline.length]!;
    n.x += (y - ny) * (z + nz);
    n.y += (z - nz) * (x + nx);
    n.z += (x - nx) * (y + ny);
  });
  n.normalize();
  const [ax, ay, az] = [Math.abs(n.x), Math.abs(n.y), Math.abs(n.z)];
  const flat = ([x, y, z]: Vec3) =>
    ax >= ay && ax >= az ? new Vector2(y, z) : ay >= az ? new Vector2(z, x) : new Vector2(x, y);
  const points = [outline, ...holes].flat();
  const position = new Float32Array(points.flat());
  const normal = new Float32Array(points.length * 3);
  for (let i = 0; i < points.length; i++) normal.set([n.x, n.y, n.z], i * 3);
  const index: number[] = [];
  const [a, b, c, d] = [new Vector3(), new Vector3(), new Vector3(), new Vector3()];
  for (const [i, j, k] of ShapeUtils.triangulateShape(
    outline.map(flat),
    holes.map((h) => h.map(flat)),
  ) as [number, number, number][]) {
    a.fromArray(points[i]!);
    d.crossVectors(b.fromArray(points[j]!).sub(a), c.fromArray(points[k]!).sub(a));
    if (d.dot(n) >= 0) index.push(i, j, k);
    else index.push(i, k, j);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(position, 3));
  g.setAttribute('normal', new BufferAttribute(normal, 3));
  g.setIndex(index);
  return g;
}

export function sheetIndex(columns: number, rows: number): number[] {
  const index: number[] = [];
  for (let r = 0; r + 1 < rows; r++) {
    for (let c = 0; c + 1 < columns; c++) {
      const [a, b] = [r * columns + c, (r + 1) * columns + c];
      index.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  return index;
}

function sheetGeometry(
  columns: number,
  points: Vec3[],
  uvs: Vec2[],
  backlight?: number[],
): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(points.flat()), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uvs.flat()), 2));
  if (backlight) g.setAttribute('backlight', new BufferAttribute(new Float32Array(backlight), 1));
  g.setIndex(columns > 1 ? sheetIndex(columns, points.length / columns) : []);
  g.computeVertexNormals();
  return g;
}

function roundedBoxGeometry([w, h, d]: Vec3, radius: number): BufferGeometry {
  const r = Math.min(radius, w / 2, h / 2, d / 2);
  if (!(r > 0)) return new BoxGeometry(w, h, d);
  const steps = roundingSegments(r) * 2 + 1;
  const g = new BoxGeometry(1, 1, 1, steps, steps, steps);
  const position = g.getAttribute('position');
  const normal = g.getAttribute('normal');
  const inner = [w / 2 - r, h / 2 - r, d / 2 - r] as const;
  const p = new Vector3();
  for (let i = 0; i < position.count; i++) {
    p.fromBufferAttribute(position, i);
    const sign = [Math.sign(p.x), Math.sign(p.y), Math.sign(p.z)] as const;
    p.set(p.x - sign[0] / 2 / steps, p.y - sign[1] / 2 / steps, p.z - sign[2] / 2 / steps);
    p.normalize();
    normal.setXYZ(i, p.x, p.y, p.z);
    position.setXYZ(
      i,
      sign[0] * inner[0] + p.x * r,
      sign[1] * inner[1] + p.y * r,
      sign[2] * inner[2] + p.z * r,
    );
  }
  return g;
}

export function shapeGeometry(shape: DrawShape): BufferGeometry {
  switch (shape.kind) {
    case 'box':
      return new BoxGeometry(...shape.size);
    case 'cylinder':
      return new CylinderGeometry(
        shape.diameter / 2,
        shape.diameter / 2,
        shape.height,
        segmentsAround(shape.diameter),
      );
    case 'roundedBox':
      return roundedBoxGeometry(shape.size, shape.radius);
    case 'lathe':
      return new LatheGeometry(
        shape.profile.map(([r, y]) => new Vector2(r, y)),
        segmentsAround(2 * Math.max(...shape.profile.map(([r]) => r))),
      );
    case 'profile': {
      const outline = new Shape(shape.outline.map(([x, y]) => new Vector2(x, y)));
      const g = new ExtrudeGeometry(outline, { depth: shape.depth, bevelEnabled: false });
      g.translate(0, 0, -shape.depth / 2);
      return g;
    }
    case 'prism': {
      const g = new ExtrudeGeometry(toShape(shape.outline, shape.holes), {
        depth: shape.top - shape.bottom,
        bevelEnabled: false,
      });
      if (shape.slope) {
        slopeVertices(
          g,
          shape.slope,
          (x, y) => [x, y],
          (z) => Math.abs(z) < 1e-6,
          (y) => shape.top - y,
        );
      }
      return g;
    }
    case 'surface': {
      const g = new ShapeGeometry(toShape(shape.outline, shape.holes, true));
      if (shape.slope) {
        slopeVertices(
          g,
          shape.slope,
          (x, y) => [x, -y],
          () => true,
          (y) => y - shape.y,
        );
      }
      return g;
    }
    case 'polygon':
      return polygonGeometry(shape.outline, shape.holes);
    case 'sheet':
      return sheetGeometry(shape.columns, shape.points, shape.uvs, shape.backlight);
  }
}

export interface Batch {
  key: string;
  group: DrawGroup;
  piece?: string;
  finish: string;
  texture?: CustomTexture;
  material: DrawMaterial | undefined;
  castShadow: boolean;
  receiveShadow: boolean;
  geometry: BufferGeometry;
  items: number;
  triangles: number;
  shadowCount?: number;
}

type Project = (px: number, py: number, pz: number, nx: number, ny: number, nz: number) => Vec2;

export const boxProjection: Project = (px, py, pz, nx, ny, nz) => {
  const [ax, ay, az] = [Math.abs(nx), Math.abs(ny), Math.abs(nz)];
  if (ay >= ax && ay >= az) return [px, pz];
  return ax >= az ? [pz, py] : [px, py];
};

export const planar = ({ origin: [ox, oy, oz], u, v }: UvFrame): Project => {
  const cross = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const length = Math.hypot(...cross) || 1;
  const w = cross.map((value) => value / length);
  const along = (a: readonly number[], x: number, y: number, z: number) =>
    x * a[0]! + y * a[1]! + z * a[2]!;
  return (px, py, pz, nx, ny, nz) => {
    const [x, y, z] = [px - ox, py - oy, pz - oz];
    const [pu, pv, pw] = [along(u, x, y, z), along(v, x, y, z), along(w, x, y, z)];
    if (Math.abs(along(w, nx, ny, nz)) >= 0.5) return [pu, pv];
    return Math.abs(along(u, nx, ny, nz)) >= Math.abs(along(v, nx, ny, nz)) ? [pw, pv] : [pu, pw];
  };
};

function projectUvs(
  position: Float32Array,
  normal: Float32Array,
  uv: Float32Array,
  start: number,
  count: number,
  project: Project,
) {
  for (let i = start; i < start + count; i++) {
    const k = i * 3;
    const [u, v] = project(
      at(position, k),
      at(position, k + 1),
      at(position, k + 2),
      at(normal, k),
      at(normal, k + 1),
      at(normal, k + 2),
    );
    uv[i * 2] = u;
    uv[i * 2 + 1] = v;
  }
}

const projectsInWorld = (shape: DrawShape) => shape.kind === 'prism' || shape.kind === 'surface';

export const finishHasTexture = (finish: string) => finishes.get(finish)?.texture !== undefined;

function rawShape(shape: DrawShape): RawShape {
  const direct =
    shape.kind === 'box'
      ? rawBox(shape.size)
      : shape.kind === 'cylinder'
        ? rawCylinder(shape.diameter / 2, shape.height)
        : undefined;
  return direct ?? rawGeometry(shapeGeometry(shape), shape.kind === 'sheet');
}

function placeWithUvs(
  item: DrawItem,
  raw: RawShape,
  {
    position,
    normal,
    uv,
  }: { position: Float32Array; normal: Float32Array; uv: Float32Array | undefined },
  v: number,
) {
  const count = raw.vertices;
  const own = raw.uv;
  const local = !own && !item.uv && !projectsInWorld(item.shape);
  if (uv && own) for (let k = 0; k < count * 2; k++) uv[v * 2 + k] = at(own, k);
  if (uv && local) projectUvs(position, normal, uv, v, count, boxProjection);
  placeVertices(position, normal, v, count, item.matrix);
  if (uv && !local && !own) {
    projectUvs(position, normal, uv, v, count, item.uv ? planar(item.uv) : boxProjection);
  }
}

function merge(
  items: DrawItem[],
  transparent: boolean,
  textured: boolean,
): { geometry: BufferGeometry; triangles: number } {
  const raws = items.map((item) => ({ item, raw: rawShape(item.shape) }));
  const vertices = raws.reduce((n, { raw }) => n + raw.vertices, 0);
  const indices = raws.reduce((n, { raw }) => n + (raw.index ? raw.index.length : raw.vertices), 0);
  const colorSize = transparent ? 4 : 3;
  const position = new Float32Array(vertices * 3);
  const normal = new Float32Array(vertices * 3);
  const color = new Float32Array(vertices * colorSize);
  const uv = textured ? new Float32Array(vertices * 2) : undefined;
  const backlight = items.some((item) => item.material?.backlit)
    ? new Float32Array(vertices)
    : undefined;
  const index = vertices > 65535 ? new Uint32Array(indices) : new Uint16Array(indices);
  let v = 0;
  let i = 0;
  for (const { item, raw } of raws) {
    const count = raw.vertices;
    raw.write(position, normal, v);
    placeWithUvs(item, raw, { position, normal, uv }, v);
    if (backlight && raw.backlight) backlight.set(raw.backlight, v);
    const [r, green, b] = linearRgb(item.tint);
    for (let k = 0; k < count; k++) {
      const to = (v + k) * colorSize;
      color[to] = r;
      color[to + 1] = green;
      color[to + 2] = b;
      if (transparent) color[to + 3] = item.material?.opacity ?? 1;
    }
    if (raw.index) for (let k = 0; k < raw.index.length; k++) index[i++] = at(raw.index, k) + v;
    else for (let k = 0; k < count; k++) index[i++] = v + k;
    v += count;
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(position, 3));
  geometry.setAttribute('normal', new BufferAttribute(normal, 3));
  geometry.setAttribute('color', new BufferAttribute(color, colorSize));
  if (uv) geometry.setAttribute('uv', new BufferAttribute(uv, 2));
  if (backlight) geometry.setAttribute('backlight', new BufferAttribute(backlight, 1));
  geometry.setIndex(new BufferAttribute(index, 1));
  return { geometry, triangles: indices / 3 };
}

export function itemsByKey(items: readonly DrawItem[]): Map<string, DrawItem[]> {
  const byKey = new Map<string, DrawItem[]>();
  for (const item of items) {
    const key = batchKey(item);
    const list = byKey.get(key);
    if (list) list.push(item);
    else byKey.set(key, [item]);
  }
  return byKey;
}

export function batchOf(key: string, list: DrawItem[]): Batch {
  const first = list[0]!;
  return {
    key,
    group: first.group,
    ...(first.piece !== undefined && { piece: first.piece }),
    finish: first.finish,
    ...(first.texture && { texture: first.texture }),
    material: first.material,
    castShadow: first.castShadow,
    receiveShadow: first.receiveShadow,
    items: list.length,
    ...merge(
      list,
      first.material?.transparent === true,
      finishHasTexture(first.finish) || first.texture !== undefined,
    ),
  };
}

export const batches = (items: readonly DrawItem[]): Batch[] =>
  [...itemsByKey(items)].map(([key, list]) => batchOf(key, list));

const materials = new Map<string, MeshStandardMaterial>();

export function batchMaterial(m: DrawMaterial | undefined, selected?: Glow): MeshStandardMaterial {
  const glow = glowOfMaterial(m, selected);
  const key = `${materialKey(m)}|${glow ? `${glow.color}/${glow.intensity}` : ''}`;
  let material = materials.get(key);
  if (!material) {
    material = new MeshStandardMaterial({
      vertexColors: true,
      transparent: m?.transparent ?? false,
      depthWrite: m?.depthWrite ?? true,
      side: m?.doubleSided ? DoubleSide : FrontSide,
      ...(m?.metalness !== undefined && { metalness: m.metalness }),
      ...(m?.roughness !== undefined && { roughness: m.roughness }),
      ...(glow && { emissive: glow.color, emissiveIntensity: glow.intensity }),
      clippingPlanes: SECTION_PLANES,
      clipShadows: true,
    });
    materials.set(key, material);
  }
  return material;
}
