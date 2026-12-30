import {
  ANGLE_STEP,
  FACTOR_STEP,
  FRACTION_STEP,
  LENGTH_STEP,
  type ParamSpec,
  type ParamTier,
} from '../params';

export const color = (value: string, tier: ParamTier = 'basic'): ParamSpec => ({
  type: 'color',
  tier,
  default: value,
});

export const length = (value: number, min: number, max: number): ParamSpec => ({
  type: 'length',
  tier: 'basic',
  default: value,
  min,
  max,
  step: LENGTH_STEP,
});

export const fixedLength = (value: number): ParamSpec => ({
  type: 'length',
  tier: 'design',
  default: value,
  min: value,
  max: value,
  step: LENGTH_STEP,
});

export const count = (
  value: number,
  min: number,
  max: number,
  each?: { minWidth: number; one: string; other: string },
): ParamSpec => ({
  type: 'count',
  tier: 'basic',
  default: value,
  min,
  max,
  ...(each && { each }),
});

export const number = (value: number, unit?: string): ParamSpec => ({
  type: 'number',
  tier: 'design',
  default: value,
  ...(unit && { unit }),
});

export const fraction = (value: number): ParamSpec => ({
  type: 'fraction',
  tier: 'basic',
  default: value,
  step: FRACTION_STEP,
});

export const angle = (value: number, min = -180, max = 180): ParamSpec => ({
  type: 'angle',
  tier: 'basic',
  default: value,
  min,
  max,
  step: ANGLE_STEP,
});

export const factor = (value: number, min: number, max: number): ParamSpec => ({
  type: 'factor',
  tier: 'basic',
  default: value,
  min,
  max,
  step: FACTOR_STEP,
});

export const choice = (options: readonly string[], value = options[0]!): ParamSpec => ({
  type: 'choice',
  tier: 'basic',
  default: value,
  options: options.map((v) => ({ value: v })),
});

export const finishChoice = (ids: readonly string[]): ParamSpec => ({
  type: 'choice',
  tier: 'basic',
  default: ids[0]!,
  options: ids.map((id) => ({ value: id })),
  finish: true,
});
