import { createElement, useEffect, useRef, useState } from 'react';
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
  const ended = useRef(onEnd);
  useEffect(() => {
    ended.current = onEnd;
  }, [onEnd]);

  useEffect(() => {
    if (sakuga) (bar as ProgressElement | null)?.set(value);
    else if (value >= 1) ended.current?.();
  }, [sakuga, bar, value]);

  useEffect(() => {
    if (!sakuga || !bar) return;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const waits: (() => void)[] = [];
    let live = true;
    const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    const done = () => {
      if (calm) return ended.current?.();
      waits.push(
        afterEffects(HOLD_MS, () => {
          if (!live) return;
          setLeaving(true);
          timers.push(setTimeout(() => ended.current?.(), LEAVE_MS));
        }),
      );
    };
    bar.addEventListener('sakuga:done', done);
    return () => {
      live = false;
      bar.removeEventListener('sakuga:done', done);
      for (const timer of timers) clearTimeout(timer);
      for (const cancel of waits) cancel();
    };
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
