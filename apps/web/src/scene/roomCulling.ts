import {
  BufferAttribute,
  Vector2,
  Vector3,
  type Box3,
  type BufferGeometry,
  type Camera,
  type Mesh,
  type Object3D,
  type WebGLRenderer,
} from 'three';
import { afterFarDraw, beforeFarDraw, farDetailOf } from '../graphics/farDetail';
import { outsideBy, type LampRoom } from '../lighting/lamps';
import { viewPlanes } from '../lighting/viewRegion';
import { visibleRooms, type VisibilityRooms } from './roomVisibility';

export const TOUCH_MARGIN = 0.05;

export interface PieceRange {
  box: Box3;
  near: readonly [number, number];
  far?: readonly [number, number];
}

interface Shown {
  near: BufferAttribute;
  far: BufferAttribute | undefined;
}

interface Culled {
  pieces: readonly PieceRange[];
  touched?: { rooms: readonly LampRoom[]; ids: readonly (readonly string[])[] };
  key: string;
  shown: Shown | undefined;
  near?: BufferAttribute | undefined;
  far?: BufferAttribute | undefined;
}

interface View {
  rooms: readonly LampRoom[];
  shown: ReadonlySet<string>;
  key: string;
}

interface Watch {
  camera: Camera;
  rooms: VisibilityRooms;
  seen: Float64Array;
  view: View | undefined;
}

const culled = new WeakMap<BufferGeometry, Culled>();
let watch: Watch | undefined;

export function touches(box: Box3, room: LampRoom): boolean {
  const m = TOUCH_MARGIN;
  if (box.max.y < room.floor - m || box.min.y > room.ceiling + m) return false;
  const cx = (box.min.x + box.max.x) / 2;
  const cz = (box.min.z + box.max.z) / 2;
  const reach = Math.hypot(box.max.x - box.min.x, box.max.z - box.min.z) / 2;
  return outsideBy(room.outline, cx, cz) <= reach + m;
}

export const roomsTouched = (box: Box3, rooms: readonly LampRoom[]): string[] =>
  rooms.filter((room) => touches(box, room)).map((room) => room.id);

export const pieceShown = (touched: readonly string[], shown: ReadonlySet<string>): boolean =>
  touched.length === 0 || touched.some((id) => shown.has(id));

const FREED = ['__roomsNear', '__roomsFar'] as const;

function freeShown(this: BufferGeometry) {
  const c = culled.get(this);
  if (c?.near) this.setAttribute(FREED[0], c.near);
  if (c?.far) this.setAttribute(FREED[1], c.far);
  culled.delete(this);
}

export function cullByRoom(geometry: BufferGeometry, pieces: readonly PieceRange[]): void {
  culled.set(geometry, { pieces, key: '', shown: undefined });
  geometry.addEventListener('dispose', freeShown);
}

export function cullRooms(camera: Camera, rooms: VisibilityRooms | undefined): void {
  watch = rooms && { camera, rooms, seen: new Float64Array(32).fill(NaN), view: undefined };
}

const at = new Vector3();

function moved(w: Watch): boolean {
  const { matrixWorld, projectionMatrix } = w.camera;
  let changed = false;
  for (let i = 0; i < 16; i += 1) {
    const world = matrixWorld.elements[i] ?? 0;
    const projection = projectionMatrix.elements[i] ?? 0;
    if (w.seen[i] !== world || w.seen[i + 16] !== projection) changed = true;
    w.seen[i] = world;
    w.seen[i + 16] = projection;
  }
  return changed;
}

function viewOf(w: Watch): View | undefined {
  if (!moved(w)) return w.view;
  w.camera.getWorldPosition(at);
  const shown = visibleRooms(w.rooms, [at.x, at.y, at.z], viewPlanes(w.camera));
  if (!shown) return (w.view = undefined);
  const key = [...shown].sort().join('|');
  if (key !== w.view?.key) w.view = { rooms: w.rooms.rooms, shown, key };
  return w.view;
}

type Index = Uint16Array | Uint32Array;

function kept(
  from: BufferAttribute,
  into: BufferAttribute | undefined,
  ranges: readonly (readonly [number, number] | undefined)[],
): BufferAttribute {
  const source = from.array as Index;
  const target =
    into ??
    new BufferAttribute(
      source instanceof Uint32Array
        ? new Uint32Array(source.length)
        : new Uint16Array(source.length),
      1,
    );
  const array = target.array as Index;
  let n = 0;
  for (const range of ranges) {
    if (!range) continue;
    array.set(source.subarray(range[0], range[0] + range[1]), n);
    n += range[1];
  }
  const counted: { count: number } = target;
  counted.count = n;
  target.needsUpdate = true;
  return target;
}

function shownOf(geometry: BufferGeometry, c: Culled, v: View): Shown | undefined {
  if (c.key === v.key) return c.shown;
  c.key = v.key;
  if (c.touched?.rooms !== v.rooms)
    c.touched = { rooms: v.rooms, ids: c.pieces.map((p) => roomsTouched(p.box, v.rooms)) };
  const ids = c.touched.ids;
  const drawn = c.pieces.filter((_, i) => pieceShown(ids[i] ?? [], v.shown));
  const index = geometry.index;
  if (drawn.length === c.pieces.length || !index) return (c.shown = undefined);
  c.near = kept(
    index,
    c.near,
    drawn.map((p) => p.near),
  );
  const far = farDetailOf(geometry);
  c.far = far
    ? kept(
        far.index,
        c.far,
        drawn.map((p) => p.far),
      )
    : undefined;
  return (c.shown = { near: c.near, far: c.far });
}

const full = new WeakMap<BufferGeometry, BufferAttribute | null>();
const buffer = new Vector2();

function beforeDraw(
  this: Object3D,
  renderer: WebGLRenderer,
  _scene: unknown,
  camera: Camera,
  geometry: BufferGeometry,
) {
  const c = culled.get(geometry);
  const v = c && watch?.camera === camera ? viewOf(watch) : undefined;
  const shown = c && v ? shownOf(geometry, c, v) : undefined;
  if (shown) {
    full.set(geometry, geometry.index);
    geometry.setIndex(shown.near);
  }
  beforeFarDraw(this, geometry, camera, renderer.getDrawingBufferSize(buffer).y, shown?.far);
}

function afterDraw(
  this: Object3D,
  _renderer: WebGLRenderer,
  _scene: unknown,
  _camera: Camera,
  geometry: BufferGeometry,
) {
  afterFarDraw(geometry);
  if (!full.has(geometry)) return;
  geometry.setIndex(full.get(geometry) ?? null);
  full.delete(geometry);
}

export const ROOM_HOOKS = {
  onBeforeRender: beforeDraw as Mesh['onBeforeRender'],
  onAfterRender: afterDraw as Mesh['onAfterRender'],
};

export function drawByRoom(mesh: Object3D | null): void {
  if (!mesh) return;
  mesh.onBeforeRender = ROOM_HOOKS.onBeforeRender;
  mesh.onAfterRender = ROOM_HOOKS.onAfterRender;
}
