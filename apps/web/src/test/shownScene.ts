import { useEffect } from 'react';
import { stopLoading } from '../loading/loading';

export function useLoadingScreenGone(): void {
  useEffect(() => {
    stopLoading();
  }, []);
}
