import type { GraphicsChoice } from '@my-home/shared';

export type Graphics = Omit<GraphicsChoice, 'backdrop'> & {
  backdrop: GraphicsChoice['backdrop'] | undefined;
};

export function graphicsDefaults(phone: boolean): Graphics {
  return {
    quality: phone ? 'auto' : 'beautiful',
    gpu: 'auto',
    pixelRatio: phone ? '1.5' : '2',
    antialiasing: 'best',
    stepDown: true,
    dynamicLighting: true,
    lamps: phone ? 6 : 12,
    environmentLight: true,
    ambientOcclusion: 'high',
    sun: 'live',
    sunMinute: 720,
    shadows: true,
    sunShadowMap: phone ? 1024 : 2048,
    softShadows: true,
    contactHardening: false,
    shadowLamps: phone ? 0 : 4,
    tufts: true,
    surfaceNoise: !phone,
    effects: true,
    motion: 'system',
    backdrop: undefined,
    toneMapping: 'neutral',
    exposure: 0,
    whiteBalance: 6500,
    contrast: phone ? 'off' : 'medium',
    dither: true,
    renderSamples: 256,
    renderBounces: 8,
    denoiser: 'small',
    renderWidth: 1920,
    handDelegate: 'GPU',
    diagnostics: false,
    diagnosticsFrames: false,
  };
}
