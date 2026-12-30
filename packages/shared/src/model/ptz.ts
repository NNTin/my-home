import { z } from 'zod';
import { HOME_PTZ_KEYS, type CameraCapability, type Pivot } from '../catalog/camera';
import type { ParamValues } from '../catalog/params';
import { MODEL_TURN } from '../catalog/piece-models';

export const PtzState = z.strictObject({
  pan: z.number(),
  tilt: z.number(),
  zoom: z.number().positive(),
});
export type PtzState = z.infer<typeof PtzState>;

export const ptzWithin = (camera: CameraCapability) =>
  z.strictObject({
    pan: z.number().min(camera.pan[0]).max(camera.pan[1]),
    tilt: z.number().min(camera.tilt[0]).max(camera.tilt[1]),
    zoom: z.number().min(camera.zoom[0]).max(camera.zoom[1]),
  });

export const REST_PTZ: PtzState = { pan: 0, tilt: 0, zoom: 1 };

const clamp = (value: number, [min, max]: readonly [number, number]) =>
  Math.min(max, Math.max(min, value));

export const clampPtz = (state: PtzState, camera: CameraCapability): PtzState => ({
  pan: clamp(state.pan, camera.pan),
  tilt: clamp(state.tilt, camera.tilt),
  zoom: clamp(state.zoom, camera.zoom),
});

export function homePtz(camera: CameraCapability, values: ParamValues): PtzState {
  const read = (axis: keyof PtzState) => {
    const value = values[HOME_PTZ_KEYS[axis]];
    return typeof value === 'number' ? value : REST_PTZ[axis];
  };
  return clampPtz({ pan: read('pan'), tilt: read('tilt'), zoom: read('zoom') }, camera);
}

export interface FieldOfView {
  horizontal: number;
  vertical: number;
  diagonal: number;
}

const RAD = Math.PI / 180;
const angleOfHalf = (tangent: number) => (2 * Math.atan(tangent)) / RAD;

export function fovAt(zoom: number, camera: CameraCapability): FieldOfView {
  const diagonal = Math.tan((camera.fovDiagonal * RAD) / 2) / zoom;
  const across = Math.hypot(camera.aspect, 1);
  return {
    horizontal: angleOfHalf((diagonal * camera.aspect) / across),
    vertical: angleOfHalf(diagonal / across),
    diagonal: angleOfHalf(diagonal),
  };
}

type Vec3 = [x: number, y: number, z: number];

export interface CameraPlacement {
  position: readonly [number, number, number];
  rotationY: number;
}

export interface LensPose {
  position: Vec3;
  forward: Vec3;
  right: Vec3;
  up: Vec3;
}

const turnY = (angle: number, [x, y, z]: Pivot): Vec3 => {
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  return [x * c + z * s, y, z * c - x * s];
};

const turnX = (angle: number, [x, y, z]: Pivot): Vec3 => {
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  return [x, y * c - z * s, y * s + z * c];
};

const plus = (a: Pivot, b: Pivot): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const minus = (a: Pivot, b: Pivot): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

export function lensPose(
  placement: CameraPlacement,
  state: PtzState,
  camera: CameraCapability,
): LensPose {
  const { pan, tilt, lens } = camera.pivots;
  const heading = placement.rotationY + MODEL_TURN;
  const turned = (v: Pivot) => turnY(heading, turnY(-state.pan * RAD, turnX(state.tilt * RAD, v)));
  const fromTilt = turnX(state.tilt * RAD, minus(lens, tilt));
  const fromPan = turnY(-state.pan * RAD, plus(minus(tilt, pan), fromTilt));
  return {
    position: plus(placement.position, turnY(heading, plus(pan, fromPan))),
    forward: turned([0, 0, -1]),
    right: turned([1, 0, 0]),
    up: turned([0, 1, 0]),
  };
}
