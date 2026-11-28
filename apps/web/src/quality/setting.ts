import { useCallback, useState } from 'react';
import { storedIfPossible } from '../storage/storedIfPossible';

export const QUALITIES = ['fast', 'auto', 'beautiful'] as const;
export type Quality = (typeof QUALITIES)[number];

export const QUALITY_KEY = 'my-home.quality';

export const parseQuality = (value: unknown): Quality | undefined =>
  QUALITIES.find((q) => q === value);

export const defaultQuality = (phone: boolean): Quality => (phone ? 'auto' : 'beautiful');

export function resolveQuality(source: {
  search: string;
  stored: string | null | undefined;
  phone: boolean;
}): Quality {
  return (
    parseQuality(new URLSearchParams(source.search).get('quality')) ??
    parseQuality(source.stored) ??
    defaultQuality(source.phone)
  );
}

export const qualityLabel = (quality: Quality, phone: boolean): string =>
  ({
    fast: 'Fast',
    auto: phone ? 'Automatic' : 'Auto',
    beautiful: phone ? 'Always beautiful' : 'Beautiful',
  })[quality];

function stored(): string | null {
  try {
    return window.localStorage.getItem(QUALITY_KEY);
  } catch {
    return null;
  }
}

export function useQuality(phone: boolean): [Quality, (quality: Quality) => void] {
  const [found] = useState(() => ({
    url: parseQuality(new URLSearchParams(window.location.search).get('quality')),
    stored: parseQuality(stored()),
  }));
  const [chosen, setChosen] = useState<Quality>();
  const choose = useCallback((quality: Quality) => {
    setChosen(quality);
    storedIfPossible(() => window.localStorage.setItem(QUALITY_KEY, quality));
  }, []);
  return [chosen ?? found.url ?? found.stored ?? defaultQuality(phone), choose];
}
