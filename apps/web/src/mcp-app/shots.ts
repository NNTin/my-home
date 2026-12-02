import type { CaptureView, ViewerCamera } from '@my-home/shared/viewer';
import type { Vec2, Vec3 } from '../geom/types';
import { frameFor, scenePieces, type FrameRequest } from '../placements/focus';
import { distanceFor } from '../scene/SceneCanvas';
import { CUTAWAY_SIDE, viewFrame } from '../views/named';
import { frameOf, type Cut, type LoadedScene } from './load';

export interface Shot {
  camera: ViewerCamera;
  cut?: Cut;
}

const DEG = Math.PI / 180;
const ANGLE_ELEVATION = 40 * DEG;
const PIECE_FOV = 30;
const TOP_FOV = 20;
const TOP_TILT = 1e-3;
const TOP_MARGIN = 0.6;
const DEFAULT_FOV = 20;

export function frameCamera(
  frame: FrameRequest,
  aspect: number,
  fov = frame.fov ?? DEFAULT_FOV,
): ViewerCamera {
  const distance = distanceFor(frame, fov, aspect);
  const [x, y, z] = frame.center;
  const [fx, fy, fz] = frame.from;
  return {
    position: [x + fx * distance, y + fy * distance, z + fz * distance],
    target: [x, y, z],
    fov,
  };
}

export function angleSide(index: number, count: number): Vec2 {
  const turn = (2 * Math.PI * (index % count)) / count;
  const [x, z] = CUTAWAY_SIDE;
  return [x * Math.cos(turn) - z * Math.sin(turn), x * Math.sin(turn) + z * Math.cos(turn)];
}

const fromSide = ([x, z]: Vec2): Vec3 => [
  x * Math.cos(ANGLE_ELEVATION),
  Math.sin(ANGLE_ELEVATION),
  z * Math.cos(ANGLE_ELEVATION),
];

function fromAbove(scene: LoadedScene, roomId: string | undefined): FrameRequest | undefined {
  const rooms = roomId === undefined ? scene.rooms : scene.rooms.filter((r) => r.id === roomId);
  if (rooms.length === 0) return undefined;
  const points = rooms.flatMap((r) => r.floor.outline);
  const xs = points.map((p) => p[0]);
  const zs = points.map((p) => p[1]);
  const [minX, maxX, minZ, maxZ] = [
    Math.min(...xs),
    Math.max(...xs),
    Math.min(...zs),
    Math.max(...zs),
  ];
  const length = Math.hypot(1, TOP_TILT);
  return {
    center: [(minX + maxX) / 2, rooms[0]!.floor.y, (minZ + maxZ) / 2],
    radius: 0,
    from: [0, 1 / length, TOP_TILT / length],
    fov: TOP_FOV,
    extent: [(maxX - minX) / 2 + TOP_MARGIN, (maxZ - minZ) / 2 + TOP_MARGIN],
  };
}

function ofPiece(scene: LoadedScene, useId: string, aspect: number): Shot | undefined {
  const item = scene.cutFor('none').furniture.find((f) => f.id === useId);
  if (item) {
    const [x, y, z] = item.position;
    const { width, depth, height } = item.size;
    const frame = frameFor(scene.base, {
      center: [x, y + height / 2, z],
      radius: Math.hypot(width, depth, height) / 2,
      exterior: false,
    });
    return { camera: frameCamera(frame, aspect, PIECE_FOV) };
  }
  const piece = scenePieces(scene.base).get(useId);
  return (
    piece && { camera: frameCamera(frameFor(scene.base, piece), aspect, PIECE_FOV), cut: 'none' }
  );
}

export function shotFor(scene: LoadedScene, view: CaptureView, aspect: number): Shot | undefined {
  const known = (roomId: string | undefined) =>
    roomId === undefined || scene.rooms.some((r) => r.id === roomId);
  switch (view.kind) {
    case 'apartment':
      return { camera: frameCamera(viewFrame(scene.base, scene.view), aspect) };
    case 'room':
      return known(view.roomId)
        ? { camera: frameCamera(frameOf(scene, view.roomId), aspect) }
        : undefined;
    case 'piece':
      return ofPiece(scene, view.useId, aspect);
    case 'angle': {
      if (!known(view.roomId)) return undefined;
      const side = angleSide(view.index, view.count);
      const frame = frameOf(scene, view.roomId ?? null);
      return { camera: frameCamera({ ...frame, from: fromSide(side) }, aspect), cut: side };
    }
    case 'top': {
      const frame = fromAbove(scene, view.roomId);
      return frame && { camera: frameCamera(frame, aspect) };
    }
  }
}
