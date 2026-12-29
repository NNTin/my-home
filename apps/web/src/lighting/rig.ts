import { Color } from 'three';
import type { Vec3 } from '../geom/types';
import { solarDirection, type SceneTime } from './sceneTime';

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
  skyLight?: number;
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

const mix = (night: number, day: number, fraction: number) => night + (day - night) * fraction;

export const NIGHT_ENVIRONMENT = 0.18;
const smooth = (fraction: number) => {
  const t = Math.max(0, Math.min(1, fraction));
  return t * t * (3 - 2 * t);
};

export function withSceneTime(rig: LightRig, time: SceneTime, northBearing: number): LightRig {
  const direction = solarDirection(time, northBearing);
  const [, altitude] = direction;
  const skyLight = smooth((altitude + 0.13) / 0.25);
  const sunLight = smooth(altitude / 0.2);
  const sun =
    altitude >= 0
      ? {
          direction,
          color: new Color('#ffc084').lerp(new Color(rig.sun.color), sunLight).getStyle(),
          intensity: rig.sun.intensity * sunLight,
        }
      : {
          direction: direction.map((axis) => -axis) as Vec3,
          color: '#b2c9ff',
          intensity: 0.16 * smooth(-altitude / 0.2),
        };
  return {
    ...rig,
    sun,
    skyLight,
    environment: rig.environment * mix(NIGHT_ENVIRONMENT, 1, skyLight),
    lamps: { ...rig.lamps, intensity: rig.lamps.intensity * mix(1.7, 1, skyLight) },
  };
}

export const daylitEnvironment = (rig: Pick<LightRig, 'environment' | 'skyLight'>): number =>
  rig.environment / mix(NIGHT_ENVIRONMENT, 1, rig.skyLight ?? 1);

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

export function rigBackdrop(rig: LightRig, eye: boolean): BackdropColors {
  const base = backdropColors(rig.backdrop, eye);
  if (rig.backdrop !== 'sky' || rig.skyLight === undefined) return base;
  return {
    top: new Color('#191f3d').lerp(new Color(base.top), rig.skyLight).getStyle(),
    bottom: new Color('#343c62').lerp(new Color(base.bottom), rig.skyLight).getStyle(),
  };
}
