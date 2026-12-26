import type { PerfWhatIf } from '@my-home/shared/perf-measure';

export interface LightState {
  point: boolean;
  visible: boolean;
  castShadow: boolean;
  intensity: number;
}

const KEPT_LAMPS: Partial<Record<PerfWhatIf, number>> = { 'lamps-2': 2, 'lamps-0': 0 };

export function shown(lights: readonly LightState[], whatIf: PerfWhatIf | undefined): LightState[] {
  if (whatIf === 'shadows-off') return lights.map((light) => ({ ...light, castShadow: false }));
  const most = whatIf === undefined ? undefined : KEPT_LAMPS[whatIf];
  if (most === undefined) return lights.map((light) => ({ ...light }));
  const kept = new Set(
    lights
      .map((light, index) => ({ light, index }))
      .filter(({ light }) => light.point && light.visible)
      .sort((a, b) => b.light.intensity - a.light.intensity || a.index - b.index)
      .slice(0, most)
      .map(({ index }) => index),
  );
  return lights.map((light, index) =>
    light.point && !kept.has(index) ? { ...light, visible: false } : { ...light },
  );
}
