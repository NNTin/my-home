import type { GraphicsChoice, Preset } from '@my-home/shared';
import { devicePreset, PRESET_VALUES } from './presets';

export type Graphics = Omit<GraphicsChoice, 'backdrop'> & {
  backdrop: GraphicsChoice['backdrop'] | undefined;
};

export function presetDefaults(preset: Preset): Graphics {
  return {
    preset,
    gpu: 'auto',
    renderScale: 1,
    stepDown: true,
    dynamicLighting: true,
    environmentLight: true,
    sun: 'live',
    sunMinute: 720,
    shadows: true,
    effects: true,
    motion: 'system',
    backdrop: undefined,
    toneMapping: 'neutral',
    exposure: 0,
    whiteBalance: 6500,
    dither: true,
    renderSamples: 256,
    renderBounces: 8,
    denoiser: 'small',
    renderWidth: 1920,
    handDelegate: 'GPU',
    diagnostics: false,
    diagnosticsFrames: false,
    ...PRESET_VALUES[preset],
  };
}

export const graphicsDefaults = (phone: boolean): Graphics => presetDefaults(devicePreset(phone));
