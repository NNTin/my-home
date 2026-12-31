import { N8AOPass } from 'n8ao';
import type { Camera, DirectionalLight, Scene, WebGLRenderer, WebGLRenderTarget } from 'three';
import { createTufts } from './tufts';
import { shadeWithContact, type ContactShading } from './occlusion-shaders';
import { chunkLoaded } from '../published/states';
import { createBloom, type Bloom } from './bloom';

chunkLoaded('render-beautiful');

export type OcclusionLevel = 'ultra' | 'high' | 'low' | 'off';

export interface BeautifulExtras {
  occlusion: OcclusionLevel;
  tufts: boolean;
  bloom?: boolean;
}

export interface OcclusionFrame {
  sun: DirectionalLight | undefined;
  moving: boolean;
}

export interface AmbientOcclusion {
  readonly shades: boolean;
  readonly shadesMoving: boolean;
  readonly bloom?: Bloom | undefined;
  render(
    renderer: WebGLRenderer,
    scene: Scene,
    camera: Camera,
    beauty: WebGLRenderTarget,
    into: WebGLRenderTarget,
    frame: OcclusionFrame,
  ): void;
  dispose(): void;
}

const RADIUS = 0.6;
export const OCCLUSION_INTENSITY = 1;
const FALLOFF = 1;
const SAMPLES = { ultra: 48, high: 32, low: 12 } as const;
const CONTACT_SAMPLES = { ultra: 12, high: 8, low: 4 } as const;
const DENOISE_SAMPLES = { ultra: 16, high: 16, low: 8 } as const;
const DENOISE_RADIUS = 12;

type Level = keyof typeof SAMPLES;

interface Shading {
  readonly pass: N8AOPass;
  readonly contact: ContactShading;
  width: number;
  height: number;
}

function shading(scene: Scene, camera: Camera, level: Level, halfRes: boolean): Shading {
  const pass = new N8AOPass(scene, camera, 1, 1);
  const own = pass.beautyRenderTarget;
  const contact = shadeWithContact(pass, CONTACT_SAMPLES[level]);
  const { configuration } = pass;
  configuration.autoRenderBeauty = false;
  pass.autoDetectTransparency = false;
  configuration.transparencyAware = false;
  configuration.accumulate = false;
  configuration.gammaCorrection = false;
  configuration.screenSpaceRadius = false;
  configuration.aoRadius = RADIUS;
  configuration.distanceFalloff = FALLOFF;
  configuration.intensity = OCCLUSION_INTENSITY;
  configuration.aoSamples = SAMPLES[level];
  configuration.denoiseSamples = DENOISE_SAMPLES[level];
  configuration.denoiseRadius = DENOISE_RADIUS;
  configuration.halfRes = halfRes;
  own.dispose();
  return { pass, contact, width: 0, height: 0 };
}

function shade(
  shaded: Shading,
  renderer: WebGLRenderer,
  frame: { scene: Scene; camera: Camera; sun: DirectionalLight | undefined },
  beauty: WebGLRenderTarget,
  into: WebGLRenderTarget,
) {
  const { pass } = shaded;
  pass.scene = frame.scene;
  pass.camera = frame.camera;
  pass.beautyRenderTarget = beauty;
  if (beauty.width !== shaded.width || beauty.height !== shaded.height) {
    shaded.width = beauty.width;
    shaded.height = beauty.height;
    pass.setSize(shaded.width, shaded.height);
  }
  const { environment, environmentIntensity } = frame.scene;
  shaded.contact.light(frame.camera, {
    sun: frame.sun,
    ambient: environment ? environmentIntensity : 0,
  });
  pass.render(renderer, into);
}

function release({ pass }: Shading) {
  pass.writeTargetInternal?.dispose();
  pass.readTargetInternal?.dispose();
  pass.accumulationRenderTarget?.dispose();
  pass.depthDownsampleTarget?.dispose();
}

export function createAmbientOcclusion(
  scene: Scene,
  camera: Camera,
  phone: boolean,
  extras: BeautifulExtras = { occlusion: 'high', tufts: true },
): AmbientOcclusion {
  const level: Level = extras.occlusion === 'off' ? 'low' : extras.occlusion;
  const still = shading(scene, camera, level, phone || level === 'low');
  const shadesMoving = !phone && level !== 'low';
  let moving: Shading | undefined;
  const tufts = extras.tufts ? createTufts(scene) : undefined;
  const bloom = extras.bloom === true ? createBloom() : undefined;
  return {
    shades: extras.occlusion !== 'off',
    shadesMoving,
    bloom,
    render(renderer, frameScene, frameCamera, beauty, into, frame) {
      const shaded =
        frame.moving && shadesMoving ? (moving ??= shading(scene, camera, level, true)) : still;
      const drawn = { scene: frameScene, camera: frameCamera, sun: frame.sun };
      shade(shaded, renderer, drawn, beauty, into);
    },
    dispose() {
      tufts?.dispose();
      bloom?.dispose();
      release(still);
      if (moving) release(moving);
    },
  };
}
