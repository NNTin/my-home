import { N8AOPass } from 'n8ao';
import type { Camera, Scene, WebGLRenderer, WebGLRenderTarget } from 'three';
import { createTufts } from './tufts';
import { chunkLoaded } from '../published/states';

chunkLoaded('render-beautiful');

export interface BeautifulExtras {
  occlusion: 'high' | 'low' | 'off';
  tufts: boolean;
}

export interface AmbientOcclusion {
  readonly shades: boolean;
  render(
    renderer: WebGLRenderer,
    scene: Scene,
    camera: Camera,
    beauty: WebGLRenderTarget,
    into: WebGLRenderTarget,
  ): void;
  dispose(): void;
}

const RADIUS = 0.6;
const INTENSITY = 3;
const FALLOFF = 1;
const SAMPLES = { high: 32, low: 12 } as const;
const DENOISE_SAMPLES = { high: 16, low: 8 } as const;
const DENOISE_RADIUS = 12;

export function createAmbientOcclusion(
  scene: Scene,
  camera: Camera,
  phone: boolean,
  extras: BeautifulExtras = { occlusion: 'high', tufts: true },
): AmbientOcclusion {
  const level = extras.occlusion === 'off' ? 'low' : extras.occlusion;
  const pass = new N8AOPass(scene, camera, 1, 1);
  const own = pass.beautyRenderTarget;
  pass.configuration.autoRenderBeauty = false;
  pass.autoDetectTransparency = false;
  pass.configuration.transparencyAware = false;
  pass.configuration.accumulate = false;
  pass.configuration.gammaCorrection = false;
  pass.configuration.screenSpaceRadius = false;
  pass.configuration.aoRadius = RADIUS;
  pass.configuration.distanceFalloff = FALLOFF;
  pass.configuration.intensity = INTENSITY;
  pass.configuration.aoSamples = SAMPLES[level];
  pass.configuration.denoiseSamples = DENOISE_SAMPLES[level];
  pass.configuration.denoiseRadius = DENOISE_RADIUS;
  pass.configuration.halfRes = phone || level === 'low';
  own.dispose();
  const tufts = extras.tufts ? createTufts(scene) : undefined;
  let width = 0;
  let height = 0;
  return {
    shades: extras.occlusion !== 'off',
    render(renderer, frameScene, frameCamera, beauty, into) {
      pass.scene = frameScene;
      pass.camera = frameCamera;
      pass.beautyRenderTarget = beauty;
      if (beauty.width !== width || beauty.height !== height) {
        width = beauty.width;
        height = beauty.height;
        pass.setSize(width, height);
      }
      pass.render(renderer, into);
    },
    dispose() {
      tufts?.dispose();
      pass.writeTargetInternal?.dispose();
      pass.readTargetInternal?.dispose();
      pass.accumulationRenderTarget?.dispose();
      pass.depthDownsampleTarget?.dispose();
    },
  };
}
