import type { Camera, Scene, WebGLRenderer } from 'three';
import type { Tier } from '../quality/governor';

export interface DepthFirst {
  draw(renderer: WebGLRenderer, scene: Scene, camera: Camera): void;
}

export type Antialiasing = 'supersampled' | 'best' | 'fxaa' | 'off';

export const targetSamples = (tier: Tier, antialiasing: Antialiasing = 'best'): number =>
  tier === 'beautiful' && (antialiasing === 'best' || antialiasing === 'supersampled') ? 4 : 0;

export const MOVING_SCALE = 0.75;

export const outputSwitches = {
  fxaa: true,
  grading: true,
  scale: 1,
  movingScale: MOVING_SCALE,
  bloom: true,
  depthPrepass: undefined as DepthFirst | undefined,
};

export const usesFxaa = (tier: Tier, antialiasing: Antialiasing = 'best'): boolean =>
  outputSwitches.fxaa && antialiasing !== 'off' && targetSamples(tier, antialiasing) === 0;
