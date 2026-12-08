import type { HomeModel, SeedPlacement } from '@my-home/shared';
import type { EvidencePass } from './walk-evidence';
import { featuresOf, furnitureOf } from './walk-evidence-features';
import { readPass, type PassReading } from './walk-evidence-pass';

export interface EvidenceRequest {
  home: HomeModel;
  levelId: string;
  placements: readonly SeedPlacement[];
  passes: readonly EvidencePass[];
}

export interface EvidenceResponse {
  readings: PassReading[];
}

self.onmessage = ({ data }: MessageEvent<EvidenceRequest>) => {
  const features = featuresOf(data.home, data.levelId);
  const furniture = furnitureOf(data.placements, data.levelId);
  const readings = data.passes.map((pass) => readPass(features, furniture, pass));
  self.postMessage({ readings } satisfies EvidenceResponse);
};
