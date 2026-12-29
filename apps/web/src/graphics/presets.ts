import type { GraphicsChoice, Preset } from '@my-home/shared';

export const PRESET_OPTIONS = [
  'quality',
  'pixelRatio',
  'antialiasing',
  'lamps',
  'shadowLamps',
  'sunShadowMap',
  'softShadows',
  'contactHardening',
  'reflections',
  'ambientOcclusion',
  'tufts',
  'bloom',
  'surfaceNoise',
  'contrast',
] as const satisfies readonly (keyof GraphicsChoice)[];

export type PresetOption = (typeof PRESET_OPTIONS)[number];
export type PresetValues = Pick<GraphicsChoice, PresetOption>;

export const PRESET_VALUES: Record<Preset, PresetValues> = {
  performance: {
    quality: 'fast',
    pixelRatio: '1',
    antialiasing: 'fxaa',
    lamps: 2,
    shadowLamps: 0,
    sunShadowMap: 1024,
    softShadows: false,
    contactHardening: false,
    reflections: 'studio',
    ambientOcclusion: 'off',
    tufts: false,
    bloom: false,
    surfaceNoise: false,
    contrast: 'off',
  },
  balanced: {
    quality: 'auto',
    pixelRatio: '1.5',
    antialiasing: 'best',
    lamps: 6,
    shadowLamps: 0,
    sunShadowMap: 1024,
    softShadows: true,
    contactHardening: false,
    reflections: 'room',
    ambientOcclusion: 'high',
    tufts: true,
    bloom: false,
    surfaceNoise: false,
    contrast: 'off',
  },
  high: {
    quality: 'beautiful',
    pixelRatio: '2',
    antialiasing: 'best',
    lamps: 12,
    shadowLamps: 4,
    sunShadowMap: 2048,
    softShadows: true,
    contactHardening: false,
    reflections: 'box',
    ambientOcclusion: 'high',
    tufts: true,
    bloom: true,
    surfaceNoise: true,
    contrast: 'medium',
  },
  cinematic: {
    quality: 'beautiful',
    pixelRatio: 'screen',
    antialiasing: 'supersampled',
    lamps: 12,
    shadowLamps: 4,
    sunShadowMap: 4096,
    softShadows: true,
    contactHardening: true,
    reflections: 'box',
    ambientOcclusion: 'ultra',
    tufts: true,
    bloom: true,
    surfaceNoise: true,
    contrast: 'medium',
  },
};

export const PRESET_LABEL: Record<Preset, string> = {
  performance: 'Performance',
  balanced: 'Balanced',
  high: 'High',
  cinematic: 'Cinematic',
};

export const devicePreset = (phone: boolean): Preset => (phone ? 'balanced' : 'high');
