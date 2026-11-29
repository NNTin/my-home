import { N8AOPass } from 'n8ao';
import type { Camera, Scene, WebGLRenderer, WebGLRenderTarget } from 'three';
import { createTufts } from './tufts';
import { chunkLoaded } from '../published/states';

chunkLoaded('render-beautiful');

export interface AmbientOcclusion {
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
const SAMPLES = 32;
const DENOISE_SAMPLES = 16;
const DENOISE_RADIUS = 12;

type Held = Partial<
  Record<
    | 'writeTargetInternal'
    | 'readTargetInternal'
    | 'accumulationRenderTarget'
    | 'depthDownsampleTarget',
    { dispose(): void }
  >
>;

export function createAmbientOcclusion(
  scene: Scene,
  camera: Camera,
  phone: boolean,
): AmbientOcclusion {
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
  pass.configuration.aoSamples = SAMPLES;
  pass.configuration.denoiseSamples = DENOISE_SAMPLES;
  pass.configuration.denoiseRadius = DENOISE_RADIUS;
  pass.configuration.halfRes = phone;
  own.dispose();
  const tufts = createTufts(scene);
  let width = 0;
  let height = 0;
  return {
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
      tufts.dispose();
      const held = pass as unknown as Held;
      held.writeTargetInternal?.dispose();
      held.readTargetInternal?.dispose();
      held.accumulationRenderTarget?.dispose();
      held.depthDownsampleTarget?.dispose();
    },
  };
}
