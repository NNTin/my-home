import { createScope } from '../scope/scope';
import { beforeSceneRender } from './scene-hook';
import type { PerfGroup } from '@my-home/shared/perf-measure';
import {
  Box3,
  BufferAttribute,
  BufferGeometry,
  Color,
  InstancedMesh,
  Matrix4,
  MeshStandardMaterial,
  Quaternion,
  Vector3,
  type Camera,
  type Mesh,
  type Object3D,
  type Plane,
  type Scene,
  type RenderTarget,
} from 'three';

const LAWN = 'grass.lawn';
export const NEAR_RADIUS = 6;
const NEAR_FULL = 4.5;
const NEAR_CELL = 0.2;
const EDGE_STEP = 0.08;
const EDGE_GROWTH = 1.8;
const EDGE_INSET = 0.04;
export const MAX_TUFTS = 8192;
const LAWN_COLOR = '#606d30';
const BLADES = 4;

export type Triangle = readonly [Vector3, Vector3, Vector3];

export interface Tuft {
  x: number;
  y: number;
  z: number;
  turn: number;
  width: number;
  height: number;
  shade: number;
}

export function hash(a: number, b: number, salt = 0): number {
  let h =
    Math.imul(Math.round(a * 1000) | 0, 374761393) ^ Math.imul(Math.round(b * 1000) | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13) ^ Math.imul(salt + 1, 1274126177), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function meshTriangles(mesh: Mesh): Triangle[] {
  mesh.updateWorldMatrix(true, false);
  const position = mesh.geometry.getAttribute('position');
  const index = mesh.geometry.getIndex();
  const count = index ? index.count : position.count;
  const corner = (i: number) =>
    new Vector3()
      .fromBufferAttribute(position, index ? index.getX(i) : i)
      .applyMatrix4(mesh.matrixWorld);
  const triangles: Triangle[] = [];
  for (let i = 0; i + 2 < count; i += 3) triangles.push([corner(i), corner(i + 1), corner(i + 2)]);
  return triangles;
}

const key = (p: Vector3) => `${Math.round(p.x * 1000)},${Math.round(p.z * 1000)}`;

export function boundaryEdges(triangles: readonly Triangle[]): [Vector3, Vector3, Vector3][] {
  const sides = new Map<string, [Vector3, Vector3, Vector3] | null>();
  for (const t of triangles) {
    for (let i = 0; i < 3; i++) {
      const [a, b, c] = [t[i]!, t[(i + 1) % 3]!, t[(i + 2) % 3]!];
      const [ka, kb] = [key(a), key(b)];
      const id = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
      sides.set(id, sides.has(id) ? null : [a, b, c]);
    }
  }
  return [...sides.values()].filter((s) => s !== null);
}

const tuftAt = (x: number, y: number, z: number, grown = 1): Tuft => ({
  x,
  y,
  z,
  turn: hash(x, z, 1) * Math.PI * 2,
  width: (0.05 + 0.05 * hash(x, z, 2)) * grown,
  height: (0.05 + 0.07 * hash(x, z, 3)) * grown,
  shade: 0.8 + 0.4 * hash(x, z, 4),
});

export function edgeTufts(triangles: readonly Triangle[]): Tuft[] {
  const tufts: Tuft[] = [];
  const along = new Vector3();
  const inward = new Vector3();
  for (const [a, b, c] of boundaryEdges(triangles)) {
    along.subVectors(b, a);
    const length = along.length();
    if (length < 1e-6) continue;
    along.divideScalar(length);
    inward.subVectors(c, a).addScaledVector(along, -inward.subVectors(c, a).dot(along));
    if (inward.lengthSq() < 1e-12) continue;
    inward.normalize();
    const count = Math.max(1, Math.round(length / EDGE_STEP));
    for (let i = 0; i < count; i++) {
      const t = ((i + 0.5) / count) * length;
      const [ox, oz] = [a.x + along.x * t - inward.x * 0.02, a.z + along.z * t - inward.z * 0.02];
      if (triangles.some((other) => heightIn(other, ox, oz) !== undefined)) continue;
      const inset = EDGE_INSET * (2 * hash(a.x + along.x * t, a.z + along.z * t, 5) - 1);
      tufts.push(
        tuftAt(
          a.x + along.x * t + inward.x * inset,
          a.y + along.y * t + inward.y * inset,
          a.z + along.z * t + inward.z * inset,
          EDGE_GROWTH,
        ),
      );
    }
  }
  return tufts;
}

function heightIn([a, b, c]: Triangle, x: number, z: number): number | undefined {
  const d = (b.z - c.z) * (a.x - c.x) + (c.x - b.x) * (a.z - c.z);
  if (Math.abs(d) < 1e-12) return undefined;
  const u = ((b.z - c.z) * (x - c.x) + (c.x - b.x) * (z - c.z)) / d;
  const v = ((c.z - a.z) * (x - c.x) + (a.x - c.x) * (z - c.z)) / d;
  const w = 1 - u - v;
  return u < 0 || v < 0 || w < 0 ? undefined : u * a.y + v * b.y + w * c.y;
}

export function nearTufts(triangles: readonly Triangle[], eye: Vector3): Tuft[] {
  const tufts: Tuft[] = [];
  const reach = (axis: 'x' | 'y' | 'z') => {
    const at = triangles.flatMap((t) => t.map((p) => p[axis]));
    return Math.max(Math.min(...at) - eye[axis], eye[axis] - Math.max(...at));
  };
  if (Math.max(reach('x'), reach('y'), reach('z')) >= NEAR_RADIUS) return tufts;
  const cells = Math.ceil(NEAR_RADIUS / NEAR_CELL);
  const [cx, cz] = [Math.round(eye.x / NEAR_CELL), Math.round(eye.z / NEAR_CELL)];
  for (let i = -cells; i <= cells; i++) {
    for (let j = -cells; j <= cells; j++) {
      const [gx, gz] = [(cx + i) * NEAR_CELL, (cz + j) * NEAR_CELL];
      const x = gx + (hash(gx, gz, 6) - 0.5) * NEAR_CELL;
      const z = gz + (hash(gx, gz, 7) - 0.5) * NEAR_CELL;
      if (Math.hypot(x - eye.x, z - eye.z) >= NEAR_RADIUS) continue;
      for (const triangle of triangles) {
        const y = heightIn(triangle, x, z);
        if (y === undefined) continue;
        const distance = Math.hypot(x - eye.x, y - eye.y, z - eye.z);
        const grown = Math.min(1, (NEAR_RADIUS - distance) / (NEAR_RADIUS - NEAR_FULL));
        if (grown > 0) tufts.push(tuftAt(x, y, z, grown));
        break;
      }
    }
  }
  return tufts;
}

export function tuftGeometry(): BufferGeometry {
  const position: number[] = [];
  const color: number[] = [];
  for (let b = 0; b < BLADES; b++) {
    const angle = ((b + hash(b, 1, 8)) / BLADES) * Math.PI * 2;
    const [dx, dz] = [Math.sin(angle), Math.cos(angle)];
    const foot = 0.12;
    const lean = 0.25 + 0.25 * hash(b, 2, 8);
    const half = 0.1;
    const left = [dx * foot - dz * half, 0, dz * foot + dx * half];
    const right = [dx * foot + dz * half, 0, dz * foot - dx * half];
    const tip = [dx * lean, 0.7 + 0.3 * hash(b, 3, 8), dz * lean];
    position.push(...left, ...right, ...tip, ...right, ...left, ...tip);
    for (let side = 0; side < 2; side++)
      color.push(0.75, 0.75, 0.75, 0.75, 0.75, 0.75, 1.25, 1.25, 1.25);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  geometry.setAttribute(
    'normal',
    new BufferAttribute(
      new Float32Array(position.length).map((_, i) => (i % 3 === 1 ? 1 : 0)),
      3,
    ),
  );
  geometry.setAttribute('color', new BufferAttribute(new Float32Array(color), 3));
  return geometry;
}

function shown(object: Object3D | null): boolean {
  for (let o = object; o; o = o.parent) if (!o.visible) return false;
  return true;
}

export function stands(object: Object3D): boolean {
  const { cover } = object.userData as { cover?: boolean };
  if (cover === false) return false;
  return shown(cover === true && !object.visible ? object.parent : object);
}

const textured = (mesh: Mesh) =>
  ((mesh.material as MeshStandardMaterial).map?.image as { width?: number } | undefined)?.width !==
  1;

const COVER_HEIGHT = 0.3;
const COVER_AREA = 12;

const scratch = new Box3();
export function coverOf(object: Mesh): Box3 | undefined {
  const { geometry } = object;
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  const box = scratch.copy(geometry.boundingBox!).applyMatrix4(object.matrixWorld);
  const [w, h, d] = [box.max.x - box.min.x, box.max.y - box.min.y, box.max.z - box.min.z];
  return h > 0.005 && h <= COVER_HEIGHT && w * d <= COVER_AREA ? box.clone() : undefined;
}

export const covered = (cover: Box3, tuft: Pick<Tuft, 'x' | 'y' | 'z'>): boolean =>
  tuft.x > cover.min.x &&
  tuft.x < cover.max.x &&
  tuft.z > cover.min.z &&
  tuft.z < cover.max.z &&
  cover.min.y < tuft.y + 0.1 &&
  cover.max.y > tuft.y &&
  cover.max.y <= tuft.y + COVER_HEIGHT;

interface Lawn {
  mesh: Mesh;
  geometry: BufferGeometry;
  triangles: Triangle[];
  edge: Tuft[];
}

export interface Tufts {
  mesh: InstancedMesh;
  update(scene: Scene, camera: Camera, target: RenderTarget | null): void;
  dispose(): void;
}

export function skyLit(tufts: MeshStandardMaterial, lawns: readonly { mesh: Mesh }[]): void {
  const lawn = lawns[0]?.mesh.material as MeshStandardMaterial | undefined;
  if (!lawn) return;
  tufts.envMap = lawn.envMap;
  tufts.envMapIntensity = lawn.envMapIntensity;
}

export function createTufts(scene: Scene): Tufts {
  const geometry = tuftGeometry();
  let planes: Plane[] = [];
  scene.traverse((object) => {
    const cut = ((object as Mesh).material as MeshStandardMaterial | undefined)?.clippingPlanes;
    if (cut) planes = cut;
  });
  const material = new MeshStandardMaterial({
    name: 'tufts',
    vertexColors: true,
    roughness: 1,
    metalness: 0,
    clippingPlanes: planes,
  });
  const mesh = new InstancedMesh(geometry, material, MAX_TUFTS);
  mesh.name = 'tufts';
  mesh.userData = { perfGroup: 'tufts' satisfies PerfGroup };
  mesh.count = 0;
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  mesh.raycast = () => undefined;
  const base = new Color(LAWN_COLOR);
  const color = new Color();
  for (let i = 0; i < MAX_TUFTS; i++) mesh.setColorAt(i, base);
  scene.add(mesh);

  const lawns = new Map<Mesh, Lawn>();
  const matrix = new Matrix4();
  const turn = new Quaternion();
  const up = new Vector3(0, 1, 0);
  const at = new Vector3();
  const size = new Vector3();
  const eye = new Vector3();
  let held = '';

  const update: Tufts['update'] = (frameScene, camera, target) => {
    if (!target?.depthTexture) {
      mesh.count = 0;
      return;
    }
    const found: Lawn[] = [];
    const covers: Box3[] = [];
    frameScene.traverse((object) => {
      const lawn = object as Mesh;
      if (!lawn.isMesh || lawn === mesh || !stands(lawn)) return;
      if ((lawn.material as { name?: string }).name !== LAWN) {
        const cover = coverOf(lawn);
        if (cover) covers.push(cover);
        return;
      }
      if (!textured(lawn)) return;
      let known = lawns.get(lawn);
      if (known?.geometry !== lawn.geometry) {
        const triangles = meshTriangles(lawn);
        known = { mesh: lawn, geometry: lawn.geometry, triangles, edge: edgeTufts(triangles) };
        lawns.set(lawn, known);
      }
      found.push(known);
    });
    for (const lawn of lawns.keys()) if (!lawn.parent) lawns.delete(lawn);
    skyLit(material, found);
    camera.getWorldPosition(eye);
    const near = found.flatMap((lawn) => nearTufts(lawn.triangles, eye));
    const lying = covers.map((c) => [...c.min.toArray(), ...c.max.toArray()].join()).join(';');
    const from = near.length ? `${eye.x},${eye.y},${eye.z}` : '';
    const now = `${found.map((l) => l.geometry.uuid).join()}@${from}#${lying}`;
    if (now === held) {
      mesh.count = Math.min(MAX_TUFTS, mesh.userData.tufts as number);
      return;
    }
    held = now;
    let count = 0;
    const put = (tuft: Tuft) => {
      if (count >= MAX_TUFTS || covers.some((c) => covered(c, tuft))) return;
      turn.setFromAxisAngle(up, tuft.turn);
      matrix.compose(
        at.set(tuft.x, tuft.y, tuft.z),
        turn,
        size.set(tuft.width, tuft.height, tuft.width),
      );
      mesh.setMatrixAt(count, matrix);
      mesh.setColorAt(count, color.copy(base).multiplyScalar(tuft.shade));
      count++;
    };
    for (const lawn of found) lawn.edge.forEach(put);
    near.forEach(put);
    mesh.count = count;
    mesh.userData.tufts = count;
    for (const [attribute, itemSize] of [
      [mesh.instanceMatrix, 16],
      [mesh.instanceColor!, 3],
    ] as const) {
      attribute.clearUpdateRanges();
      attribute.addUpdateRange(0, count * itemSize);
      attribute.needsUpdate = true;
    }
  };

  const life = createScope();
  const unhook = beforeSceneRender(scene, (frameScene, camera, target) => {
    if (!life.ended) update(frameScene, camera, target);
  });

  return {
    mesh,
    update,
    dispose() {
      life.end();
      unhook();
      scene.remove(mesh);
      mesh.dispose();
      geometry.dispose();
      material.dispose();
    },
  };
}
