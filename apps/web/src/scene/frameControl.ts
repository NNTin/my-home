import { createContext, useContext } from 'react';
import type { CustomTexture } from '@my-home/shared';
import type { FinishMaterials } from '../finishes/materials';
import type { Graphics } from '../graphics/defaults';
import type { FrameGovernor, Tier } from '../quality/governor';

export type LightsAsked = Partial<
  Pick<
    Graphics,
    | 'lamps'
    | 'shadowLamps'
    | 'shadows'
    | 'contactHardening'
    | 'environmentLight'
    | 'indirectLight'
    | 'lampLight'
  >
>;

export interface FrameControl {
  governor: FrameGovernor;
  castersChanged(): void;
  materialsChanged(): void;
  finishes: FinishMaterials;
  finishShown(finish: string, texture?: CustomTexture): void;
  cameraJumped(): void;
  useStencil(): void;
  beautifulReady(): Promise<boolean>;
  idle(): Promise<void>;
  drawNow(tier: Tier): void;
  askLights(asked: LightsAsked | undefined): void;
  baking(): boolean;
}

export const FrameContext = createContext<FrameControl | undefined>(undefined);

export const useFrameControl = () => useContext(FrameContext);
