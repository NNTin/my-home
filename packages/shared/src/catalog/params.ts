import { z } from 'zod';

export type ParamTier = 'basic' | 'design';

export type ParamSpec =
  | { type: 'color'; tier: ParamTier; label: string; default: string }
  | {
      type: 'length';
      tier: ParamTier;
      label: string;
      default: number;
      min: number;
      max: number;
      step: number;
    }
  | {
      type: 'count';
      tier: ParamTier;
      label: string;
      default: number;
      min: number;
      max: number;
      each?: { minWidth: number; one: string; other: string };
    }
  | { type: 'number'; tier: 'design'; label: string; default: number; unit?: string }
  | { type: 'fraction'; tier: ParamTier; label: string; default: number; step: number }
  | {
      type: 'angle';
      tier: ParamTier;
      label: string;
      default: number;
      min: number;
      max: number;
      step: number;
    }
  | {
      type: 'choice';
      tier: ParamTier;
      label: string;
      default: string;
      options: { value: string; label: string }[];
      finish?: true;
    };

export type ParamValues = Record<string, string | number>;
export const ParamValues = z.record(z.string(), z.union([z.string(), z.number()]));

export const FRACTION_STEP = 0.05;

export const LENGTH_STEP = 0.001;

export const ANGLE_STEP = 1;
