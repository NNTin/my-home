import {
  Vector2,
  type Box3,
  type BufferGeometry,
  type Camera,
  type Mesh,
  type Object3D,
  type WebGLRenderer,
} from 'three';
import { afterFarDraw, beforeFarDraw } from '../graphics/farDetail';

export interface PieceRange {
  box: Box3;
  near: readonly [number, number];
  far?: readonly [number, number];
}

export interface RoomDraw {
  before(
    object: Object3D,
    geometry: BufferGeometry,
    camera: Camera,
    bufferHeight: number,
    pieces: readonly PieceRange[],
  ): void;
  after(geometry: BufferGeometry): void;
}

const pieces = new WeakMap<BufferGeometry, readonly PieceRange[]>();
let culler: RoomDraw | undefined;

export function cullByRoom(geometry: BufferGeometry, ranges: readonly PieceRange[]): void {
  pieces.set(geometry, ranges);
}

export function cullRooms(next: RoomDraw | undefined): void {
  culler = next;
}

const buffer = new Vector2();

function beforeDraw(
  this: Object3D,
  renderer: WebGLRenderer,
  _scene: unknown,
  camera: Camera,
  geometry: BufferGeometry,
) {
  const height = renderer.getDrawingBufferSize(buffer).y;
  const ranges = pieces.get(geometry);
  if (culler && ranges) culler.before(this, geometry, camera, height, ranges);
  else beforeFarDraw(this, geometry, camera, height);
}

function afterDraw(
  this: Object3D,
  _renderer: WebGLRenderer,
  _scene: unknown,
  _camera: Camera,
  geometry: BufferGeometry,
) {
  if (culler) culler.after(geometry);
  else afterFarDraw(geometry);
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
