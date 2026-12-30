import {
  clampPtz,
  fovAt,
  lensPose,
  MODEL_TURN,
  type CameraCapability,
  type CameraPlacement,
  type PhotoPose,
  type PtzState,
} from '@my-home/shared';
import { useSyncExternalStore } from 'react';

export const LOOK_NEAR = 0.02;
export const WHEEL_ZOOM = 0.002;

const RAD = Math.PI / 180;

export interface LensView {
  pose: PhotoPose;
  roll: number;
  fovH: number;
  aspect: number;
  near: number;
}

export function lensView(
  placement: CameraPlacement,
  state: PtzState,
  camera: CameraCapability,
): LensView {
  const [x, y, z] = lensPose(placement, state, camera).position;
  return {
    pose: {
      position: { x, y, z },
      yaw: placement.rotationY + MODEL_TURN - state.pan * RAD,
      pitch: state.tilt * RAD,
    },
    roll: 0,
    fovH: fovAt(state.zoom, camera).horizontal * RAD,
    aspect: camera.aspect,
    near: LOOK_NEAR,
  };
}

export interface FrameSize {
  width: number;
  height: number;
}

export function draggedPtz(
  state: PtzState,
  [dx, dy]: readonly [number, number],
  frame: FrameSize,
  camera: CameraCapability,
): PtzState {
  const fov = fovAt(state.zoom, camera);
  return clampPtz(
    {
      ...state,
      pan: state.pan - (dx / Math.max(frame.width, 1)) * fov.horizontal,
      tilt: state.tilt + (dy / Math.max(frame.height, 1)) * fov.vertical,
    },
    camera,
  );
}

export const zoomedPtz = (state: PtzState, factor: number, camera: CameraCapability): PtzState =>
  clampPtz({ ...state, zoom: state.zoom * factor }, camera);

export const wheelFactor = (deltaY: number) => Math.exp(-deltaY * WHEEL_ZOOM);

type Listener = () => void;

function createLookStore() {
  let looking: string | undefined;
  const listeners = new Set<Listener>();
  const become = (next: string | undefined) => {
    if (next === looking) return;
    looking = next;
    listeners.forEach((listener) => listener());
  };
  return {
    looking: (): string | undefined => looking,
    through: (id: string) => become(id),
    leave: () => become(undefined),
    subscribe(listener: Listener): () => void {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

export const lookStore = createLookStore();

export const useLooking = () => useSyncExternalStore(lookStore.subscribe, lookStore.looking);
