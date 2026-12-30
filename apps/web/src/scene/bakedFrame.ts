import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { Color } from 'three';
import { bakeUniforms } from '../finishes/bakedSurface';
import { bakeLampLight } from '../finishes/surface';
import { BakedLamps, type ShownBake } from '../lighting/bakedLamps';
import { rigBackdrop, type LightRig } from '../lighting/rig';
import type { Vec3 } from '../geom/types';
import type { LightLayer, LightLayers } from '../light-layers/light-layers';
import { inScope } from '../scope/scope';
import type { FrameControl } from './frameControl';

export const bakedLampScale = (rig: Pick<LightRig, 'lamps'>): number =>
  rig.lamps.on ? rig.lamps.intensity : 0;

export const SUN_BOUNCE = 0.5;
export const FULL_SUN = 1.6;
export const DAYLIGHT_BOUNCE: Vec3 = [1, 0.86, 0.72];

const luma = ([r, g, b]: Vec3) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

export function bakedSky(rig: LightRig): Vec3 {
  const [, up] = rig.sun.direction;
  const sun = up > 0 ? Math.min(1, rig.sun.intensity / FULL_SUN) : 0;
  const scale = rig.environment * (1 + SUN_BOUNCE * sun);
  const { r, g, b } = new Color(rigBackdrop(rig, true).top);
  const share = (luma([r, g, b]) * scale) / luma(DAYLIGHT_BOUNCE);
  const [wr, wg, wb] = DAYLIGHT_BOUNCE;
  return [wr * share, wg * share, wb * share];
}

export function useBakedLamps(invalidate: () => void): RefObject<BakedLamps | undefined> {
  const baked = useRef<BakedLamps | undefined>(undefined);
  useEffect(() => {
    const made = new BakedLamps(invalidate);
    baked.current = made;
    return () => {
      baked.current = undefined;
      made.dispose();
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

export function showBake(shown: ShownBake | undefined, scale: number, sky: Vec3): void {
  const u = bakeUniforms;
  u.bakeVolume.value = shown?.volume ?? null;
  u.bakeMap.value = shown?.map ?? null;
  u.bakeIntensity.value = shown ? scale : 0;
  const [r, g, b] = shown ? sky : [0, 0, 0];
  u.bakeSky.value.set(r, g, b);
  if (!shown) return;
  const { volumeSize, mapSize, slabs, tiles } = shown.packed;
  u.bakeVolumeSize.value.set(...volumeSize);
  u.bakeMapSize.value.set(...mapSize);
  slabs.forEach((slab, slot) => u.bakeSlab.value[slot]?.set(...slab));
  tiles.forEach((tile, slot) => u.bakeTile.value[slot]?.set(...tile));
}

const ALL_LAYERS: LightLayers = { ambient: true, lamps: true, sky: true };

export const BAKED_GAIN: Record<LightLayer, number> = { ambient: 0.34, lamps: 3.24, sky: 28 };

export const layerGain = (layers: LightLayers, layer: LightLayer): number =>
  layers[layer] ? BAKED_GAIN[layer] : 0;

export function useLightLayers(invalidate: () => void, search: string): LightLayers {
  const [layers, setLayers] = useState(ALL_LAYERS);
  useEffect(
    () =>
      inScope(async (scope) => {
        if (!new URLSearchParams(search).has('light')) return;
        const { lightLayers } = await import('../light-layers/light-layers');
        if (scope.ended) return;
        setLayers(lightLayers(search));
        invalidate();
      }),
    [invalidate, search],
  );
  return layers;
}
