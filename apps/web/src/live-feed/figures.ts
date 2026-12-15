import type { LiveDevice, LiveEntity } from '@my-home/shared/live';

export type FigureKind = 'phone-holder' | 'walker' | 'person' | 'thing';

export function figureKind({
  category,
  source,
}: Pick<LiveEntity, 'category' | 'source'>): FigureKind {
  if (category !== 'person') return 'thing';
  if (source === 'android-tracking') return 'phone-holder';
  return source === 'walk' ? 'walker' : 'person';
}

export const BODY_HEIGHT = 1.7;
export const BODY_RADIUS = 0.22;
export const HEAD_RADIUS = 0.11;
export const ARM_REACH = 0.34;
export const PHONE = { width: 0.075, height: 0.16, depth: 0.012 } as const;
export const DEFAULT_DEVICE: LiveDevice = { height: 1.35, pitch: 0, roll: 0 };
export const VIEW_LENGTH = 1.4;
export const VIEW_HALF_ANGLE = 0.3;
export const FOOTPRINT = { length: 0.2, width: 0.08, apart: 0.09, stride: 0.13 } as const;
export const TRIPOD = { spread: 0.28, leg: 0.02 } as const;
export const CAMERA = { width: 0.2, height: 0.13, depth: 0.1, lens: 0.045 } as const;

export interface PhoneTransforms {
  phone: { position: [number, number, number]; rotation: [number, number, number] };
  body: { position: [number, number, number]; height: number };
  looksAt: [number, number, number];
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export function phoneTransforms(device: LiveDevice = DEFAULT_DEVICE): PhoneTransforms {
  const height = clamp(device.height, 0, 3);
  const stand = clamp(height + 0.3, 0.9, BODY_HEIGHT);
  const [cos, sin] = [Math.cos(device.pitch), Math.sin(device.pitch)];
  return {
    phone: { position: [0, height, 0], rotation: [device.pitch, 0, device.roll] },
    body: { position: [0, 0, ARM_REACH], height: stand },
    looksAt: [0, height + sin * VIEW_LENGTH, -cos * VIEW_LENGTH],
  };
}

export function footprints(): { x: number; z: number }[] {
  const { apart, stride } = FOOTPRINT;
  return [
    { x: -apart, z: -stride / 2 },
    { x: apart, z: stride / 2 },
  ];
}
