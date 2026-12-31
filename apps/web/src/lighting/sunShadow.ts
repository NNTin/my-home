import {
  Box3,
  InstancedMesh,
  Matrix4,
  Vector3,
  type Camera,
  type DirectionalLight,
  type Mesh,
  type Object3D,
} from 'three';
import type { Vec3 } from '../geom/types';
import type { BakeBlocker } from './bakeBlockers';
import type { BakeApertures } from './bakeOpenings';
import { roomAt, type LampRoom, type RoomSpace } from './lamps';
import {
  boxFaces,
  clipPolyhedron,
  conePlanes,
  outsideOf,
  viewPlanes,
  type Point,
} from './viewRegion';

export const MARGIN = 0.25;
const DEPTH_MARGIN = 0.5;
const NEAREST = 0.1;
export const MIN_SIDE = 4;
export const MOVING_GROWTH = 2;
const SAME = 1e-6;

export interface ShadowRect {
  left: number;
  right: number;
  bottom: number;
  top: number;
}

export interface SunInterior {
  rooms: readonly LampRoom[];
  covered?: readonly RoomSpace[] | undefined;
  min: Vec3;
  max: Vec3;
  portals: readonly (readonly Vec3[])[];
  apertures?: BakeApertures | undefined;
  blockers?: readonly BakeBlocker[] | undefined;
}

export interface SunView {
  camera: Camera;
  interior?: SunInterior | undefined;
}

export type FitKind = 'whole' | 'view';

const corner = new Vector3();
const from = new Vector3();
const to = new Vector3();
const box = new Box3();

export function lightView(light: DirectionalLight, target = new Matrix4()): Matrix4 {
  light.updateMatrixWorld();
  light.target.updateMatrixWorld();
  from.setFromMatrixPosition(light.matrixWorld);
  to.setFromMatrixPosition(light.target.matrixWorld);
  return target.identity().lookAt(from, to, light.shadow.camera.up).setPosition(from).invert();
}

function localBox(mesh: Mesh): Box3 | null {
  if (mesh instanceof InstancedMesh) {
    mesh.computeBoundingBox();
    return mesh.boundingBox;
  }
  if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
  return mesh.geometry.boundingBox;
}

export function viewInside(
  interior: SunInterior | undefined,
  eye: boolean,
  { x, y, z }: Vector3,
): SunInterior | undefined {
  return eye && interior && roomAt(interior.rooms, [x, y, z]) ? interior : undefined;
}

const sameRect = (a: ShadowRect, b: ShadowRect) =>
  Math.abs(a.left - b.left) < SAME &&
  Math.abs(a.right - b.right) < SAME &&
  Math.abs(a.bottom - b.bottom) < SAME &&
  Math.abs(a.top - b.top) < SAME;

const contains = (outer: ShadowRect, inner: ShadowRect) =>
  inner.left >= outer.left - SAME &&
  inner.right <= outer.right + SAME &&
  inner.bottom >= outer.bottom - SAME &&
  inner.top <= outer.top + SAME;

function viewKey(view: SunView, into: Float64Array) {
  const { camera, interior } = view;
  into.set(camera.matrixWorld.elements, 0);
  into.set(camera.projectionMatrix.elements, 16);
  into[32] = interior ? 1 : 0;
}

const sameKey = (a: Float64Array, b: Float64Array) => a.every((v, i) => v === b[i]);

export class SunFit {
  kind: FitKind = 'whole';
  private readonly light = new Matrix4();
  private readonly world = new Box3();
  private readonly low = new Vector3();
  private readonly high = new Vector3();
  private deepest = Infinity;
  private rect: ShadowRect | undefined;
  private readonly checked = new Float64Array(33).fill(Number.NaN);
  private readonly key = new Float64Array(33);
  private covered = true;

  get gathered(): boolean {
    return this.low.x <= this.high.x;
  }

  get fitted(): ShadowRect | undefined {
    return this.rect;
  }

  gather(root: Object3D, sun: DirectionalLight): boolean {
    lightView(sun, this.light);
    this.world.makeEmpty();
    this.low.setScalar(Infinity);
    this.high.setScalar(-Infinity);
    this.deepest = Infinity;
    root.updateMatrixWorld();
    root.traverseVisible((object) => {
      const mesh = object as Mesh;
      if (!mesh.isMesh || !(mesh.castShadow || mesh.receiveShadow)) return;
      const local = localBox(mesh);
      if (!local || local.isEmpty()) return;
      box.copy(local);
      for (let i = 0; i < 8; i++) {
        corner
          .set(
            i & 1 ? box.max.x : box.min.x,
            i & 2 ? box.max.y : box.min.y,
            i & 4 ? box.max.z : box.min.z,
          )
          .applyMatrix4(mesh.matrixWorld);
        this.world.expandByPoint(corner);
        corner.applyMatrix4(this.light);
        this.deepest = Math.min(this.deepest, corner.z);
        if (!mesh.castShadow) continue;
        this.low.min(corner);
        this.high.max(corner);
      }
    });
    this.kind = 'whole';
    this.rect = undefined;
    this.checked.fill(Number.NaN);
    return this.gathered;
  }

  wholeRect(): ShadowRect | undefined {
    if (!this.gathered) return undefined;
    return {
      left: this.low.x - MARGIN,
      right: this.high.x + MARGIN,
      bottom: this.low.y - MARGIN,
      top: this.high.y + MARGIN,
    };
  }

  viewRect(view: SunView, grow = 0): ShadowRect | undefined {
    const whole = this.wholeRect();
    if (!whole) return undefined;
    const planes = viewPlanes(view.camera);
    const { min, max } = this.world;
    const worldFaces = () => boxFaces([min.x, min.y, min.z], [max.x, max.y, max.z]);
    const e = this.light.elements;
    let left = Infinity;
    let right = -Infinity;
    let bottom = Infinity;
    let top = -Infinity;
    const take = (faces: Point[][]) => {
      for (const face of faces) {
        for (const [x, y, z] of face) {
          const lx = e[0] * x + e[4] * y + e[8] * z + e[12];
          const ly = e[1] * x + e[5] * y + e[9] * z + e[13];
          left = Math.min(left, lx);
          right = Math.max(right, lx);
          bottom = Math.min(bottom, ly);
          top = Math.max(top, ly);
        }
      }
    };
    const inside = view.interior;
    if (inside) {
      const lo: Point = [
        Math.max(min.x, inside.min[0]),
        Math.max(min.y, inside.min[1]),
        Math.max(min.z, inside.min[2]),
      ];
      const hi: Point = [
        Math.min(max.x, inside.max[0]),
        Math.min(max.y, inside.max[1]),
        Math.min(max.z, inside.max[2]),
      ];
      if (lo[0] < hi[0] && lo[1] < hi[1] && lo[2] < hi[2])
        take(clipPolyhedron(boxFaces(lo, hi), planes));
      const apex = corner.setFromMatrixPosition(view.camera.matrixWorld);
      const at: Point = [apex.x, apex.y, apex.z];
      for (const portal of inside.portals) {
        if (outsideOf(planes, portal)) continue;
        take(clipPolyhedron(worldFaces(), [...planes, ...conePlanes(at, portal)]));
      }
    } else take(clipPolyhedron(worldFaces(), planes));
    if (left > right || bottom > top) return undefined;
    const span = (a: number, b: number, low: number, high: number): [number, number] => {
      const from = Math.max(a, low + MARGIN);
      const to = Math.min(b, high - MARGIN);
      const short = Math.max(0, MIN_SIDE - (to - from)) / 2;
      const out = short + grow + MARGIN;
      return [Math.max(low, from - out), Math.min(high, to + out)];
    };
    const [l, r] = span(left, right, whole.left, whole.right);
    const [b, t] = span(bottom, top, whole.bottom, whole.top);
    if (l >= r || b >= t) return undefined;
    return { left: l, right: r, bottom: b, top: t };
  }

  fit(sun: DirectionalLight, view: SunView | undefined, grow = 0): boolean {
    const whole = this.wholeRect();
    if (!whole) return false;
    const seen = view && this.viewRect(view, grow);
    const rect = view ? (seen ?? this.rect ?? whole) : whole;
    this.kind = view ? 'view' : 'whole';
    if (view) {
      viewKey(view, this.checked);
      this.covered = true;
    }
    if (this.rect && sameRect(this.rect, rect)) return false;
    this.rect = rect;
    const camera = sun.shadow.camera;
    camera.left = rect.left;
    camera.right = rect.right;
    camera.bottom = rect.bottom;
    camera.top = rect.top;
    camera.near = Math.max(NEAREST, -this.high.z - DEPTH_MARGIN);
    camera.far = -this.deepest + DEPTH_MARGIN;
    camera.updateProjectionMatrix();
    return true;
  }

  covers(view: SunView): boolean {
    if (this.kind === 'whole' || !this.rect) return true;
    viewKey(view, this.key);
    if (sameKey(this.key, this.checked)) return this.covered;
    this.checked.set(this.key);
    const seen = this.viewRect(view);
    this.covered = !seen || contains(this.rect, seen);
    return this.covered;
  }

  fits(view: SunView): boolean {
    if (!this.gathered) return true;
    if (this.kind !== 'view' || !this.rect) return false;
    const seen = this.viewRect(view);
    return !seen || sameRect(seen, this.rect);
  }
}
