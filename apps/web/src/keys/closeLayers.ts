import { useEffect, useRef } from 'react';
import { inScope } from '../scope/scope';
import { keptByTarget } from './actions';

const open: object[] = [];

export const closeLayers = (): number => open.length;

export function useCloseLayer(close: () => void, on = true): void {
  const latest = useRef(close);
  useEffect(() => {
    latest.current = close;
  });
  useEffect(() => {
    if (!on) return;
    const layer = {};
    open.push(layer);
    const end = inScope((scope) => {
      const onKey = (event: KeyboardEvent) => {
        if (event.key !== 'Escape' || open.at(-1) !== layer || keptByTarget(event)) return;
        event.preventDefault();
        latest.current();
      };
      scope.listen(window, 'keydown', onKey, { capture: true });
    });
    return () => {
      end();
      open.splice(open.indexOf(layer), 1);
    };
  }, [on]);
}
