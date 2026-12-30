import { z } from 'zod';

export type ParamTier = 'basic' | 'design';

export type ParamSpec =
  | { type: 'color'; tier: ParamTier; default: string }
  | {
      type: 'length';
      tier: ParamTier;
      default: number;
      min: number;
      max: number;
      step: number;
    }
  | {
      type: 'count';
      tier: ParamTier;
      default: number;
      min: number;
      max: number;
      each?: { minWidth: number; one: string; other: string };
    }
  | { type: 'number'; tier: 'design'; default: number; unit?: string }
  | { type: 'fraction'; tier: ParamTier; default: number; step: number }
  | {
      type: 'angle';
      tier: ParamTier;
      default: number;
      min: number;
      max: number;
      step: number;
    }
  | {
      type: 'factor';
      tier: ParamTier;
      default: number;
      min: number;
      max: number;
      step: number;
    }
  | {
      type: 'choice';
      tier: ParamTier;
      default: string;
      options: { value: string }[];
      finish?: true;
    };

type Labelled<S> = S extends { type: 'choice' }
  ? Omit<S, 'options'> & { label: string; options: { value: string; label: string }[] }
  : S & { label: string };

export type ListedParamSpec = Labelled<ParamSpec>;

export type ParamValues = Record<string, string | number>;
export const ParamValues = z.record(z.string(), z.union([z.string(), z.number()]));

export const FRACTION_STEP = 0.05;

export const LENGTH_STEP = 0.001;

export const ANGLE_STEP = 1;

export const FACTOR_STEP = 0.05;
