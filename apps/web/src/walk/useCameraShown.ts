import { useEffect } from 'react';
import { hideClock } from '../hud/clockOutlet';

export function useCameraShown(
  open: boolean,
  inPage: boolean,
  onCamera: ((open: boolean) => void) | undefined,
): void {
  useEffect(() => {
    onCamera?.(open);
  }, [open, onCamera]);
  useEffect(() => () => onCamera?.(false), [onCamera]);
  useEffect(() => {
    hideClock(inPage);
    return () => hideClock(false);
  }, [inPage]);
}
