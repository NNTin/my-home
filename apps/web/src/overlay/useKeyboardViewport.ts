import { useEffect } from 'react';

const KEYBOARD_SHARE = 0.75;

export function useKeyboardViewport(enabled: boolean) {
  useEffect(() => {
    const viewport = window.visualViewport;
    const root = document.documentElement;
    if (!enabled || !viewport) return;
    let full = { width: viewport.width, height: viewport.height };
    const update = () => {
      if (viewport.width !== full.width || viewport.height > full.height)
        full = { width: viewport.width, height: viewport.height };
      const open = viewport.height < full.height * KEYBOARD_SHARE;
      root.classList.toggle('keyboard-open', open);
      if (open) root.style.setProperty('--app-height', `${Math.round(viewport.height)}px`);
      else root.style.removeProperty('--app-height');
      if (!open) return;
      window.scrollTo(0, 0);
      const field = document.activeElement;
      if (field instanceof HTMLElement && field.closest('.sheet'))
        field.scrollIntoView?.({ block: 'nearest' });
    };
    update();
    viewport.addEventListener('resize', update);
    viewport.addEventListener('scroll', update);
    return () => {
      viewport.removeEventListener('resize', update);
      viewport.removeEventListener('scroll', update);
      root.classList.remove('keyboard-open');
      root.style.removeProperty('--app-height');
    };
  }, [enabled]);
}
