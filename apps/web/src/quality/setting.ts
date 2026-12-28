import { useCallback } from 'react';
import { QUALITIES, type Quality } from '@my-home/shared';
import { graphicsDefaults, setGraphics, useGraphics } from '../graphics/settings';

export { QUALITIES, type Quality };

export const parseQuality = (value: unknown): Quality | undefined =>
  QUALITIES.find((q) => q === value);

export const defaultQuality = (phone: boolean): Quality => graphicsDefaults(phone).quality;

export const QUALITY_LABEL: Record<Quality, string> = {
  fast: 'Fast',
  auto: 'Auto',
  beautiful: 'Beautiful',
};

export function useQuality(phone: boolean): [Quality, (quality: Quality) => void] {
  const { quality } = useGraphics(phone);
  const choose = useCallback((next: Quality) => setGraphics('quality', next), []);
  return [quality, choose];
}
