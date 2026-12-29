import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import { bakeUniforms } from '../finishes/bakedSurface';
import { bakeLampLight } from '../finishes/surface';
import { BakedLamps, type ShownBake } from '../lighting/bakedLamps';
import { bakeClient } from '../lighting/bakeWorker';
import type { LightRig } from '../lighting/rig';
import type { FrameControl } from './frameControl';

export const bakedLampScale = (rig: Pick<LightRig, 'lamps'>): number =>
  rig.lamps.on ? rig.lamps.intensity : 0;

export function useBakedLamps(invalidate: () => void): RefObject<BakedLamps | undefined> {
  const baked = useRef<BakedLamps | undefined>(undefined);
  useEffect(() => {
    const baking = bakeClient();
    const made = new BakedLamps(baking.baker, invalidate);
    baked.current = made;
    return () => {
      baked.current = undefined;
      made.stop();
      baking.close();
    };
  }, [invalidate]);
  return baked;
}

export function useBakedPrograms(
  on: boolean,
  changes: Pick<FrameControl, 'materialsChanged'>,
): void {
  useLayoutEffect(() => {
    if (bakeLampLight(on)) changes.materialsChanged();
  }, [on, changes]);
}

export function showBake(shown: ShownBake | undefined, scale: number): void {
  const u = bakeUniforms;
  u.bakeVolume.value = shown?.volume ?? null;
  u.bakeMap.value = shown?.map ?? null;
  u.bakeIntensity.value = shown ? scale : 0;
  if (!shown) return;
  const { volumeSize, mapSize, slabs, tiles } = shown.packed;
  u.bakeVolumeSize.value.set(...volumeSize);
  u.bakeMapSize.value.set(...mapSize);
  slabs.forEach((slab, slot) => u.bakeSlab.value[slot]?.set(...slab));
  tiles.forEach((tile, slot) => u.bakeTile.value[slot]?.set(...tile));
}
