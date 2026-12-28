import { z } from 'zod';

export const FinishId = z
  .string()
  .regex(
    /^[a-z][a-z0-9-]*\.[a-z][a-z0-9-]*$/,
    'Finish ids look like "material.name" (a-z, 0-9, "-")',
  )
  .max(64)
  .meta({ id: 'FinishId', description: 'A finish in the library, e.g. "tile.oak-look".' });
export type FinishId = z.infer<typeof FinishId>;

export const FINISH_SURFACES = [
  'floor',
  'wall',
  'ceiling',
  'facade',
  'roof',
  'ground',
  'part',
] as const;
export type FinishSurface = (typeof FINISH_SURFACES)[number];

export const TEXTURE_MAPS = ['color', 'normal', 'roughness'] as const;
export type TextureMap = (typeof TEXTURE_MAPS)[number];

export const TEXTURE_LICENCE = 'CC0-1.0';

export const TEXTURE_PROVIDERS = ['Poly Haven', 'ambientCG'] as const;
export type TextureProvider = (typeof TEXTURE_PROVIDERS)[number];

export interface FinishTone {
  brightness: number;
  saturation: number;
}

export interface FinishTiles {
  sourceMetres: number;
  length: number;
  width: number;
  joint: number;
  perRow: number;
  rows: number;
  jointColor: string;
}

export interface FinishSource {
  provider: TextureProvider;
  assetId: string;
  url: string;
  licence: typeof TEXTURE_LICENCE;
  fetched: string;
  crop?: number;
  tone?: FinishTone;
}

export interface FinishCut {
  tiles?: FinishTiles;
  phoneColorQuality?: number;
}

export interface FinishTexture {
  id: string;
  maps: readonly TextureMap[];
  sharedWith?: string;
}

export interface MeasuredRoughness {
  mean: number;
  base: number;
  perLuminance: number;
}

export interface Finish {
  id: string;
  name: string;
  surfaces: readonly FinishSurface[];
  texture?: FinishTexture;
  tileSize?: number;
  tileHeight?: number;
  tint: string;
  tintable: boolean;
  roughness: number;
  metalness: number;
}

export interface FinishAbout {
  description: string;
  source?: FinishSource;
}

export type ListedFinish = Finish & FinishAbout;
