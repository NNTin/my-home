import type { ListedType } from '@my-home/shared';
import type { CatalogParameter } from './shapes';

export function parametersOf(type: ListedType): CatalogParameter[] {
  const parameters: CatalogParameter[] = [];
  for (const [key, spec] of Object.entries(type.params)) {
    if (spec.tier !== 'basic') continue;
    parameters.push({
      key,
      label: spec.label,
      type: spec.type,
      default: spec.default,
      min: 'min' in spec ? spec.min : spec.type === 'fraction' ? 0 : null,
      max: 'max' in spec ? spec.max : spec.type === 'fraction' ? 1 : null,
      step: 'step' in spec ? spec.step : null,
      options: spec.type === 'choice' ? spec.options.map((o) => ({ ...o })) : null,
    });
  }
  return parameters;
}
