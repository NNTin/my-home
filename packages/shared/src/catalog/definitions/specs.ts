import { finishes } from '../../finishes/library';
import { ANGLE_STEP, FRACTION_STEP, LENGTH_STEP, type ParamSpec, type ParamTier } from '../params';

export const color = (label: string, value: string, tier: ParamTier = 'basic'): ParamSpec => ({
  type: 'color',
  tier,
  label,
  default: value,
});

export const length = (label: string, value: number, min: number, max: number): ParamSpec => ({
  type: 'length',
  tier: 'basic',
  label,
  default: value,
  min,
  max,
  step: LENGTH_STEP,
});

export const fixedLength = (label: string, value: number): ParamSpec => ({
  type: 'length',
  tier: 'design',
  label,
  default: value,
  min: value,
  max: value,
  step: LENGTH_STEP,
});

export const count = (
  label: string,
  value: number,
  min: number,
  max: number,
  each?: { minWidth: number; one: string; other: string },
): ParamSpec => ({
  type: 'count',
  tier: 'basic',
  label,
  default: value,
  min,
  max,
  ...(each && { each }),
});

export const number = (label: string, value: number, unit?: string): ParamSpec => ({
  type: 'number',
  tier: 'design',
  label,
  default: value,
  ...(unit && { unit }),
});

export const fraction = (label: string, value: number): ParamSpec => ({
  type: 'fraction',
  tier: 'basic',
  label,
  default: value,
  step: FRACTION_STEP,
});

export const angle = (label: string, value: number, min = -180, max = 180): ParamSpec => ({
  type: 'angle',
  tier: 'basic',
  label,
  default: value,
  min,
  max,
  step: ANGLE_STEP,
});

export const choice = (
  label: string,
  options: Record<string, string>,
  value = Object.keys(options)[0]!,
): ParamSpec => ({
  type: 'choice',
  tier: 'basic',
  label,
  default: value,
  options: Object.entries(options).map(([v, l]) => ({ value: v, label: l })),
});

export const finishChoice = (label: string, ids: readonly string[]): ParamSpec => ({
  type: 'choice',
  tier: 'basic',
  label,
  default: ids[0]!,
  options: ids.map((id) => ({ value: id, label: finishes.get(id)?.name ?? id })),
  finish: true,
});
