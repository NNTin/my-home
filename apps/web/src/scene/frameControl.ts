import { createContext, useContext } from 'react';
import type { CustomTexture } from '@my-home/shared';
import type { FinishMaterials } from '../finishes/materials';
import type { FrameGovernor, Tier } from '../quality/governor';

export interface FrameControl {
  governor: FrameGovernor;
  castersChanged(): void;
  materialsChanged(): void;
  finishes: FinishMaterials;
  finishShown(finish: string, texture?: CustomTexture): void;
  cameraJumped(): void;
  useStencil(): void;
  beautifulReady(): Promise<boolean>;
  drawNow(tier: Tier): void;
}

export const FrameContext = createContext<FrameControl | undefined>(undefined);

export const useFrameControl = () => useContext(FrameContext);
