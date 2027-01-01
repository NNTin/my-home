import { useEffect } from 'react';

declare global {
  interface Window {
    __myHomeRequestMarkers?: number;
  }
}

export function useRequestMarkerProbe(count: number): void {
  useEffect(() => {
    window.__myHomeRequestMarkers = count;
    return () => {
      delete window.__myHomeRequestMarkers;
    };
  }, [count]);
}
