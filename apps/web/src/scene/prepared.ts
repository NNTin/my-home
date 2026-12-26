import type { HomeModel } from '@my-home/shared';
import { buildHome, type HomeScene } from '../builder/buildHome';
import { shellItems } from '../builder/drawList';
import { measured } from '../loading/sceneSteps';
import type { OverrideMap } from '../placements/firstLoad';
import { batches, type Batch } from './batches';

export interface Prepared {
  model: HomeModel;
  overrides: OverrideMap;
  scene: HomeScene;
  shell?: { planColours: boolean; batches: Batch[] };
}

let prepared: Prepared | undefined;

export const keepPrepared = (next: Prepared | undefined) => {
  prepared = next;
};

export function houseOf(model: HomeModel, overrides: OverrideMap): HomeScene {
  if (prepared?.model === model && prepared.overrides === overrides) return prepared.scene;
  return measured('house', () => buildHome(model, overrides));
}

export function shellOf(scene: HomeScene, planColours: boolean): Batch[] {
  const made = prepared?.shell;
  if (prepared && made && prepared.scene === scene && made.planColours === planColours) {
    delete prepared.shell;
    return made.batches;
  }
  return measured('shell', () => batches(shellItems(scene, { planColours })));
}
