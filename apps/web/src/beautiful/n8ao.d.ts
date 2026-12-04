declare module 'n8ao' {
  import type { Camera, Color, Scene, WebGLRenderer, WebGLRenderTarget } from 'three';

  export class N8AOPass {
    constructor(scene: Scene, camera: Camera, width?: number, height?: number);
    scene: Scene;
    camera: Camera;
    beautyRenderTarget: WebGLRenderTarget;
    autoDetectTransparency: boolean;
    renderToScreen: boolean;
    configuration: {
      aoSamples: number;
      aoRadius: number;
      aoTones: number;
      denoiseSamples: number;
      denoiseRadius: number;
      denoiseIterations: number;
      distanceFalloff: number;
      intensity: number;
      color: Color;
      gammaCorrection: boolean;
      screenSpaceRadius: boolean;
      halfRes: boolean;
      autoRenderBeauty: boolean;
      transparencyAware: boolean;
      accumulate: boolean;
    };
    setSize(width: number, height: number): void;
    render(renderer: WebGLRenderer, writeBuffer: WebGLRenderTarget | null): void;
    dispose?(): void;
    writeTargetInternal?: WebGLRenderTarget;
    readTargetInternal?: WebGLRenderTarget;
    accumulationRenderTarget?: WebGLRenderTarget;
    depthDownsampleTarget?: WebGLRenderTarget;
  }
}
