import type { ParamSpec } from './params';

export type Range = readonly [min: number, max: number];
export type Pivot = readonly [x: number, y: number, z: number];

export type PtzAxis = 'pan' | 'tilt' | 'zoom';

export interface CameraCapability {
  pan: Range;
  tilt: Range;
  zoom: Range;
  fovDiagonal: number;
  aspect: number;
  lensNode: 'lens';
  pivots: { pan: Pivot; tilt: Pivot; lens: Pivot };
  sources: Record<PtzAxis | 'fov', string>;
}

export const HOME_PTZ_KEYS = { pan: 'homePan', tilt: 'homeTilt', zoom: 'homeZoom' } as const;

export const HOME_PTZ_SPECS = { pan: 'angle', tilt: 'angle', zoom: 'factor' } as const;

export const PIXY_PAN_DEGREES = 150;
export const PIXY_TILT_DOWN_DEGREES = -80;
export const PIXY_TILT_UP_DEGREES = 90;
export const PIXY_ZOOM_MAX = 1.5;
export const PIXY_FOV_DIAGONAL_DEGREES = 73;

export const EMEET_PIXY_CAMERA: CameraCapability = {
  pan: [-PIXY_PAN_DEGREES, PIXY_PAN_DEGREES],
  tilt: [PIXY_TILT_DOWN_DEGREES, PIXY_TILT_UP_DEGREES],
  zoom: [1, PIXY_ZOOM_MAX],
  fovDiagonal: PIXY_FOV_DIAGONAL_DEGREES,
  aspect: 16 / 9,
  lensNode: 'lens',
  pivots: {
    pan: [0, 0.0408, 0],
    tilt: [0, 0.0779, -0.0103],
    lens: [0, 0.0772, -0.0269],
  },
  sources: {
    pan: '310° in all (Digital Camera World review, Mighty Gadget launch specs); −150° to +150° in emeet-pixyd',
    tilt: '180° in all (launch specs), −90° to +90° in emeet-pixyd; below about −80° the head covers its lens (NNTin/emeet-pixyd#2)',
    zoom: '1.5× digital, none in 4K (launch specs); 100 to 150 % in emeet-pixyd',
    fov: '73° (Gadget Flow spec sheet), read as the diagonal at 16:9',
  },
};

const AXES: readonly PtzAxis[] = ['pan', 'tilt', 'zoom'];

function homeProblem(
  params: Readonly<Record<string, ParamSpec>>,
  camera: CameraCapability,
  axis: PtzAxis,
): string | undefined {
  const key = HOME_PTZ_KEYS[axis];
  const spec = params[key];
  const [min, max] = camera[axis];
  const ranged = spec?.type === HOME_PTZ_SPECS[axis] && spec.tier === 'basic' && 'min' in spec;
  if (!ranged) return `a camera needs a basic ${HOME_PTZ_SPECS[axis]} parameter "${key}"`;
  return spec.min === min && spec.max === max
    ? undefined
    : `"${key}" goes from ${min} to ${max}, the camera's ${axis}`;
}

function rangeProblem(camera: CameraCapability, axis: PtzAxis): string | undefined {
  const [min, max] = camera[axis];
  if (!(min < max)) return `the camera's ${axis} ${min} to ${max} is no range`;
  return axis === 'zoom' && min < 1
    ? `the camera's zoom starts at 1 or more, not ${min}`
    : undefined;
}

export function cameraProblem(type: {
  camera?: CameraCapability;
  model?: string;
  params: Readonly<Record<string, ParamSpec>>;
}): string | undefined {
  const camera = type.camera;
  if (!camera) return undefined;
  if (type.model === undefined) return 'a camera is drawn from a model with a lens node';
  if (!(camera.fovDiagonal > 0 && camera.fovDiagonal < 180))
    return `the camera's field of view ${camera.fovDiagonal}° is not between 0° and 180°`;
  if (!(camera.aspect > 0)) return `the camera's aspect ${camera.aspect} is not positive`;
  return (
    AXES.map((axis) => rangeProblem(camera, axis)).find(Boolean) ??
    AXES.map((axis) => homeProblem(type.params, camera, axis)).find(Boolean)
  );
}
