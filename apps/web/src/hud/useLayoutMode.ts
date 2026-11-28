import { useCallback, useSyncExternalStore } from 'react';

export type LayoutMode = 'desktop' | 'portrait' | 'landscape';

export const MOBILE_QUERY = '(max-width: 768px), (max-height: 500px), (pointer: coarse)';
export const LANDSCAPE_QUERY = '(orientation: landscape)';

export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const list = window.matchMedia?.(query);
      list?.addEventListener('change', onChange);
      return () => list?.removeEventListener('change', onChange);
    },
    [query],
  );
  return useSyncExternalStore(subscribe, () => window.matchMedia?.(query).matches ?? false);
}

export function useLayoutMode(): LayoutMode {
  const mobile = useMediaQuery(MOBILE_QUERY);
  const landscape = useMediaQuery(LANDSCAPE_QUERY);
  if (!mobile) return 'desktop';
  return landscape ? 'landscape' : 'portrait';
}
