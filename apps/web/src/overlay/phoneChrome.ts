import { useLayoutEffect, useRef, type RefObject } from 'react';
import { useFirstRunHints, useNoticeAfter } from './Hints';
import type { SheetSnap } from './Sheet';

export type Covered = 'nothing' | 'controls' | 'everything';

const KEPT = '.connect-dialog';
const SHEET = '.sheet';

export const coveredBy = (full: boolean, side: boolean): Covered =>
  !full ? 'nothing' : side ? 'controls' : 'everything';

const kept = (child: Element, covered: Covered) =>
  child.matches(KEPT) || (covered === 'controls' && child.querySelector('canvas') !== null);

export function coveredChildren(main: Element, covered: Covered): Element[] {
  if (covered === 'nothing') return [];
  return [...main.children].flatMap((child): Element[] => {
    if (child.matches(SHEET) || child.matches(KEPT)) return [];
    if (child.querySelector(SHEET)) return coveredChildren(child, covered);
    if (covered === 'controls' && child.querySelector('canvas'))
      return [...child.children].filter((inner) => !kept(inner, covered));
    return [child];
  });
}

export function useCoveredInert(main: RefObject<HTMLElement | null>, covered: Covered) {
  useLayoutEffect(() => {
    const element = main.current;
    if (!element || covered === 'nothing') return;
    const marked = new Set<Element>();
    const mark = () => {
      for (const child of coveredChildren(element, covered)) {
        if (marked.has(child) || child.hasAttribute('inert')) continue;
        child.setAttribute('inert', '');
        marked.add(child);
      }
    };
    mark();
    const watch = new MutationObserver(mark);
    watch.observe(element, { childList: true, subtree: true });
    return () => {
      watch.disconnect();
      for (const child of marked) child.removeAttribute('inert');
    };
  }, [main, covered]);
}

export function usePhoneChrome<T>(shown: boolean, snap: SheetSnap, side: boolean, notice: T) {
  const main = useRef<HTMLDivElement>(null);
  const covers = coveredBy(shown && snap === 'full', side);
  useCoveredInert(main, covers);
  const hints = useFirstRunHints();
  return { main, covers, hints, notice: useNoticeAfter(shown && hints.open, notice) };
}
