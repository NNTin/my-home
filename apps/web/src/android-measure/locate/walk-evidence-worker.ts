import { provideCatalog, type HomeModel, type SeedPlacement } from '@my-home/shared';
import { allTypes } from '@my-home/shared/all-types';
import type { EvidencePass } from './walk-evidence';
import { featuresOf, furnitureOf } from './walk-evidence-features';
import { gate, type GateResult } from './walk-evidence-gate';
import { readPass, type PassReading } from './walk-evidence-pass';

provideCatalog(allTypes);

export interface EvidenceRequest {
  home: HomeModel;
  levelId: string;
  placements: readonly SeedPlacement[];
  passes: readonly EvidencePass[];
  kept: readonly PassReading[];
}

export interface EvidenceResponse {
  readings: PassReading[];
  result: GateResult;
}

self.onmessage = ({ data }: MessageEvent<EvidenceRequest>) => {
  const features = featuresOf(data.home, data.levelId);
  const furniture = furnitureOf(data.placements, data.levelId);
  const readings = data.passes.map((pass) => readPass(features, furniture, pass));
  const result = gate(data.home, data.levelId, [...data.kept, ...readings]);
  self.postMessage({ readings, result } satisfies EvidenceResponse);
};
