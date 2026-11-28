import type { Vec3 } from '../geom/types';

export const BACKDROPS = ['sky', 'studio-light', 'studio-dark'] as const;
export type Backdrop = (typeof BACKDROPS)[number];

export interface LightRig {
  sun: {
    direction: Vec3;
    color: string;
    intensity: number;
  };
  environment: number;
  interior: number;
  lamps: {
    on: boolean;
    intensity: number;
  };
  backdrop: Backdrop;
  exposure: number;
}

export type Look = 'north' | 'east' | 'south' | 'west';

export type RigView =
  { kind: 'free' } | { kind: 'eye' } | { kind: 'cutaway' } | { kind: 'section'; look: Look };

const FREE_SUN: Vec3 = [20, 30, 15];

const DAYLIGHT: LightRig = {
  sun: { direction: FREE_SUN, color: '#ffffff', intensity: 1.6 },
  environment: 0.5,
  interior: 0.3,
  lamps: { on: true, intensity: 0.028 },
  backdrop: 'sky',
  exposure: 1,
};

const LOOKS: Record<Look, [number, number]> = {
  north: [0, -1],
  east: [1, 0],
  south: [0, 1],
  west: [-1, 0],
};

function sectionSun(look: Look): Vec3 {
  const [x, z] = LOOKS[look];
  return [-x * 20 + z * 12, 26, -z * 20 - x * 12];
}

export function rigFor(view: RigView): LightRig {
  switch (view.kind) {
    case 'free':
    case 'eye':
      return DAYLIGHT;
    case 'cutaway':
      return { ...DAYLIGHT, backdrop: 'studio-light' };
    case 'section':
      return {
        ...DAYLIGHT,
        sun: { ...DAYLIGHT.sun, direction: sectionSun(view.look) },
        backdrop: 'studio-light',
      };
  }
}

export const environmentIntensity = (rig: LightRig, underCeiling: boolean): number =>
  rig.environment * (underCeiling ? rig.interior : 1);

export const parseBackdrop = (value: unknown): Backdrop | undefined =>
  BACKDROPS.find((b) => b === value);

export const backdropRequested = (search: string): Backdrop | undefined =>
  parseBackdrop(new URLSearchParams(search).get('backdrop'));

export interface BackdropColors {
  top: string;
  bottom: string;
}

const FLAT: Record<Backdrop, string> = {
  sky: '#cfdde8',
  'studio-light': '#ffffff',
  'studio-dark': '#2e3033',
};

const EYE: Record<Backdrop, BackdropColors> = {
  sky: { top: '#b4cde3', bottom: '#e9f0f5' },
  'studio-light': { top: '#f1f2f3', bottom: '#ffffff' },
  'studio-dark': { top: '#232528', bottom: '#3a3d41' },
};

export const backdropColors = (backdrop: Backdrop, eye: boolean): BackdropColors =>
  eye ? EYE[backdrop] : { top: FLAT[backdrop], bottom: FLAT[backdrop] };
