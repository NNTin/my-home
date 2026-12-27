import { useLayoutEffect, useRef, type RefObject } from 'react';
import { useFirstRunHints, useNoticeAfter } from './Hints';
import type { SheetSnap } from './Sheet';

export type Covered = 'nothing' | 'controls' | 'everything';

const KEPT = '.connect-dialog';

export const coveredBy = (full: boolean, side: boolean): Covered =>
  !full ? 'nothing' : side ? 'controls' : 'everything';

const kept = (child: Element, covered: Covered) =>
  child.matches(KEPT) || (covered === 'controls' && child.querySelector('canvas') !== null);

export function useCoveredInert(stage: RefObject<HTMLElement | null>, covered: Covered) {
  useLayoutEffect(() => {
    const element = stage.current;
    if (!element || covered === 'nothing') return;
    const marked = new Set<Element>();
    const mark = () => {
      for (const child of element.children) {
        if (marked.has(child) || child.hasAttribute('inert') || kept(child, covered)) continue;
        child.setAttribute('inert', '');
        marked.add(child);
      }
    };
    mark();
    const watch = new MutationObserver(mark);
    watch.observe(element, { childList: true });
    return () => {
      watch.disconnect();
      for (const child of marked) child.removeAttribute('inert');
    };
  }, [stage, covered]);
}

export function usePhoneChrome<T>(shown: boolean, snap: SheetSnap, side: boolean, notice: T) {
  const stage = useRef<HTMLDivElement>(null);
  const covers = coveredBy(shown && snap === 'full', side);
  useCoveredInert(stage, covers);
  const hints = useFirstRunHints();
  return { stage, covers, hints, notice: useNoticeAfter(shown && hints.open, notice) };
}
