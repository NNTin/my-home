export const LIGHT_LAYERS = ['ambient', 'lamps', 'sky'] as const;
export type LightLayer = (typeof LIGHT_LAYERS)[number];
export type LightLayers = Readonly<Record<LightLayer, boolean>>;

export const LIGHT_PARAMETER = 'light';

export function lightLayers(search: string): LightLayers {
  const asked = new URLSearchParams(search).get(LIGHT_PARAMETER);
  if (asked === null) return { ambient: true, lamps: true, sky: true };
  const named = new Set(asked.split(','));
  return { ambient: named.has('ambient'), lamps: named.has('lamps'), sky: named.has('sky') };
}

export const layerShare = (layers: LightLayers, layer: LightLayer): number =>
  layers[layer] ? 1 : 0;
