import { TEXTURE_LICENCE, type FinishSource } from '../types';

const STARTING_LIBRARY_FETCHED = '2026-11-23';

export const polyHaven = (
  assetId: string,
  fetched = STARTING_LIBRARY_FETCHED,
  rest: Pick<FinishSource, 'tiles' | 'phoneColorQuality'> = {},
): FinishSource => ({
  provider: 'Poly Haven',
  assetId,
  url: `https://polyhaven.com/a/${assetId}`,
  licence: TEXTURE_LICENCE,
  fetched,
  ...rest,
});

export const ambientCg = (
  assetId: string,
  rest: Pick<FinishSource, 'crop' | 'tone'> = {},
  fetched = STARTING_LIBRARY_FETCHED,
): FinishSource => ({
  provider: 'ambientCG',
  assetId,
  url: `https://ambientcg.com/a/${assetId}`,
  licence: TEXTURE_LICENCE,
  fetched,
  ...rest,
});
