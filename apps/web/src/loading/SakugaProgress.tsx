import { createElement, useEffect, useEffectEvent, useState } from 'react';
import { inScope } from '../scope/scope';
import { afterEffects, HOLD_MS, LEAVE_MS } from './loading';

interface ProgressElement extends HTMLElement {
  set(n: number, instant?: boolean): void;
}

interface Props {
  value: number;
  label: string;
  onEnd?: () => void;
}

const defined = () =>
  typeof customElements !== 'undefined' && !!customElements.get('sakuga-progress');

export function SakugaProgress({ value, label, onEnd }: Props) {
  const [bar, setBar] = useState<HTMLElement | null>(null);
  const [leaving, setLeaving] = useState(false);
  const sakuga = defined();
  const ended = useEffectEvent(() => onEnd?.());

  useEffect(() => {
    if (sakuga) (bar as ProgressElement | null)?.set(value);
    else if (value >= 1) ended();
  }, [sakuga, bar, value]);

  useEffect(() => {
    if (!sakuga || !bar) return;
    return inScope((scope) => {
      const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
      scope.listen(bar, 'sakuga:done', () => {
        if (calm) return ended();
        scope.onEnd(
          afterEffects(HOLD_MS, () => {
            setLeaving(true);
            scope.after(LEAVE_MS, () => ended());
          }),
        );
      });
    });
  }, [sakuga, bar]);

  if (!sakuga)
    return (
      <>
        <progress max={1} value={value} aria-label={label} />
        <span>{Math.round(value * 100)}%</span>
      </>
    );
  return createElement('sakuga-progress', {
    ref: setBar,
    label,
    className: 'sakuga-progress',
    'data-leaving': leaving ? '' : undefined,
  });
}
