import { useEffect, useRef, type RefObject } from 'react';
import { inScope } from '../scope/scope';
import { keptByTarget } from './actions';

type Mark = RefObject<Element | null>;

const open: Mark[] = [];

export const closeLayers = (): number => open.length;

function dialogOf(event: Event): HTMLDialogElement | undefined {
  return event.composedPath().find((node) => node instanceof HTMLDialogElement);
}

function onTop(event: Event): Mark | undefined {
  const dialog = dialogOf(event);
  return open.findLast(({ current }) => {
    if (!current) return !dialog;
    return !current.closest('[hidden]') && (!dialog || dialog.contains(current));
  });
}

export function useCloseLayer(close: () => void, mark: Mark, on = true): void {
  const latest = useRef(close);
  useEffect(() => {
    latest.current = close;
  });
  useEffect(() => {
    if (!on) return;
    open.push(mark);
    const end = inScope((scope) => {
      const onKey = (event: KeyboardEvent) => {
        if (event.key !== 'Escape' || keptByTarget(event) || onTop(event) !== mark) return;
        event.preventDefault();
        latest.current();
      };
      scope.listen(window, 'keydown', onKey, { capture: true });
    });
    return () => {
      end();
      open.splice(open.indexOf(mark), 1);
    };
  }, [on, mark]);
}
