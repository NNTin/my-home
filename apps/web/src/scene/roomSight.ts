import { BufferAttribute, Vector3, type Box3, type BufferGeometry, type Camera } from 'three';
import type { HomeScene } from '../builder/buildHome';
import { afterFarDraw, beforeFarDraw, farDetailOf, type FarDraw } from '../graphics/farDetail';
import { outsideBy, type LampRoom } from '../lighting/lamps';
import { viewPlanes } from '../lighting/viewRegion';
import { chunkLoaded } from '../published/states';
import type { CutIndices, PieceRange } from './furnitureBatches';
import { visibilityRooms, visibleRooms, type VisibilityRooms } from './roomVisibility';

chunkLoaded('roomSight');

export const TOUCH_MARGIN = 0.05;

interface Shown {
  near: BufferAttribute;
  far: BufferAttribute | undefined;
}

interface Culled {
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

const piecesOf = (geometry: BufferGeometry): readonly PieceRange[] | undefined =>
  (geometry.userData as { pieces?: readonly PieceRange[] }).pieces;

const culled = new WeakMap<BufferGeometry, Culled>();

function culledOf(geometry: BufferGeometry): Culled {
  let c = culled.get(geometry);
  if (c) return c;
  c = { key: '', shown: undefined };
  culled.set(geometry, c);
  return c;
}

function freedWith(
  geometry: BufferGeometry,
  near: BufferAttribute,
  far: BufferAttribute | undefined,
) {
  const cut: CutIndices = { __roomsNear: near };
  if (far) cut['__roomsFar'] = far;
  (geometry.userData as { cut?: CutIndices }).cut = cut;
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

function shownOf(
  geometry: BufferGeometry,
  pieces: readonly PieceRange[],
  c: Culled,
  v: View,
): Shown | undefined {
  if (c.key === v.key && c.touched?.rooms === v.rooms) return c.shown;
  c.key = v.key;
  if (c.touched?.rooms !== v.rooms)
    c.touched = { rooms: v.rooms, ids: pieces.map((p) => roomsTouched(p.box, v.rooms)) };
  const ids = c.touched.ids;
  const drawn = pieces.filter((_, i) => pieceShown(ids[i] ?? [], v.shown));
  const index = geometry.index;
  if (drawn.length === pieces.length || !index) return (c.shown = undefined);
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
  freedWith(geometry, c.near, c.far);
  return (c.shown = { near: c.near, far: c.far });
}

export const sightOf = (scene: HomeScene): VisibilityRooms => visibilityRooms(scene);

export interface RoomSight extends FarDraw {
  seen(): ReadonlySet<string> | undefined;
}

export function roomDraw(rooms: VisibilityRooms, camera: Camera): RoomSight {
  const watch: Watch = { camera, rooms, seen: new Float64Array(32).fill(NaN), view: undefined };
  const full = new WeakMap<BufferGeometry, BufferAttribute | null>();
  return {
    seen() {
      camera.updateMatrixWorld();
      return viewOf(watch)?.shown;
    },
    before(object, geometry, drawn, height) {
      const pieces = piecesOf(geometry);
      const v = pieces && drawn === camera ? viewOf(watch) : undefined;
      const shown = pieces && v ? shownOf(geometry, pieces, culledOf(geometry), v) : undefined;
      if (shown) {
        full.set(geometry, geometry.index);
        geometry.setIndex(shown.near);
      }
      beforeFarDraw(object, geometry, drawn, height, shown?.far);
    },
    after(geometry) {
      afterFarDraw(geometry);
      if (!full.has(geometry)) return;
      geometry.setIndex(full.get(geometry) ?? null);
      full.delete(geometry);
    },
  };
}
