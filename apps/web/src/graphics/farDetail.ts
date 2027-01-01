import {
  Box3,
  Vector2,
  Vector3,
  type BufferAttribute,
  type BufferGeometry,
  type Camera,
  type Mesh,
  type Object3D,
  type OrthographicCamera,
  type PerspectiveCamera,
  type WebGLRenderer,
} from 'three';

export interface FarDetail {
  readonly index: BufferAttribute;
  readonly error: number;
  readonly triangles: number;
}

export const FAR_BELOW_PX = 0.4;
export const NEAR_ABOVE_PX = 0.5;

const FAR = 'far';
const FREED = '__farIndex';

export const farChosen = (pixels: number, wasFar = false): boolean =>
  pixels < (wasFar ? NEAR_ABOVE_PX : FAR_BELOW_PX);

export function pixelsPerMetre(camera: Camera, bufferHeight: number, distance: number): number {
  const ortho = camera as OrthographicCamera;
  if (ortho.isOrthographicCamera)
    return (bufferHeight * ortho.zoom) / Math.max(ortho.top - ortho.bottom, 1e-9);
  const perspective = camera as PerspectiveCamera;
  if (!perspective.isPerspectiveCamera || !(distance > 0)) return Infinity;
  const tan = Math.tan((perspective.fov * Math.PI) / 360);
  return (bufferHeight * perspective.zoom) / (2 * tan * distance);
}

export const farDetailOf = (geometry: BufferGeometry): FarDetail | undefined =>
  (geometry.userData as { [FAR]?: FarDetail })[FAR];

function freeWithGeometry(this: BufferGeometry) {
  const far = farDetailOf(this);
  if (far && this.index !== far.index) this.setAttribute(FREED, far.index);
}

export function setFarDetail(geometry: BufferGeometry, far: FarDetail): void {
  (geometry.userData as { [FAR]?: FarDetail })[FAR] = far;
  geometry.addEventListener('dispose', freeWithGeometry);
}

const bounds = new Box3();
const eye = new Vector3();
const buffer = new Vector2();

export function farFor(
  object: Object3D,
  geometry: BufferGeometry,
  camera: Camera,
  bufferHeight: number,
  wasFar?: boolean,
): boolean {
  const far = farDetailOf(geometry);
  if (!far) return false;
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  if (!geometry.boundingBox) return false;
  bounds.copy(geometry.boundingBox).applyMatrix4(object.matrixWorld);
  const distance = bounds.distanceToPoint(camera.getWorldPosition(eye));
  return farChosen(far.error * pixelsPerMetre(camera, bufferHeight, distance), wasFar);
}

const chosen = new WeakMap<Object3D, boolean>();
const nearIndex = new WeakMap<BufferGeometry, BufferAttribute | null>();

export function beforeFarDraw(
  object: Object3D,
  geometry: BufferGeometry,
  camera: Camera,
  bufferHeight: number,
  farIndex?: BufferAttribute,
): void {
  const far = farDetailOf(geometry);
  if (!far) return;
  const isFar = farFor(object, geometry, camera, bufferHeight, chosen.get(object));
  chosen.set(object, isFar);
  if (!isFar) return;
  nearIndex.set(geometry, geometry.index);
  geometry.setIndex(farIndex ?? far.index);
}

export function afterFarDraw(geometry: BufferGeometry): void {
  if (!nearIndex.has(geometry)) return;
  geometry.setIndex(nearIndex.get(geometry) ?? null);
  nearIndex.delete(geometry);
}

export interface FarDraw {
  before(object: Object3D, geometry: BufferGeometry, camera: Camera, bufferHeight: number): void;
  after(geometry: BufferGeometry): void;
}

let instead: FarDraw | undefined;

export function drawFarBy(next: FarDraw | undefined): void {
  instead = next;
}

function beforeDraw(
  this: Object3D,
  renderer: WebGLRenderer,
  _scene: unknown,
  camera: Camera,
  geometry: BufferGeometry,
) {
  (instead?.before ?? beforeFarDraw)(
    this,
    geometry,
    camera,
    renderer.getDrawingBufferSize(buffer).y,
  );
}

function afterDraw(
  this: Object3D,
  _renderer: WebGLRenderer,
  _scene: unknown,
  _camera: Camera,
  geometry: BufferGeometry,
) {
  (instead?.after ?? afterFarDraw)(geometry);
}

export const FAR_HOOKS = {
  onBeforeRender: beforeDraw as Mesh['onBeforeRender'],
  onAfterRender: afterDraw as Mesh['onAfterRender'],
};

export function drawFarWhenSmall(mesh: Object3D | null): void {
  if (!mesh) return;
  mesh.onBeforeRender = FAR_HOOKS.onBeforeRender;
  mesh.onAfterRender = FAR_HOOKS.onAfterRender;
}

export const drawnFar = (object: Object3D): boolean => chosen.get(object) ?? false;
