import { createElement, useEffect, useImperativeHandle, type Ref } from 'react';
import { useHost } from './useElement';

interface ToastElement extends HTMLElement {
  show(text?: string): void;
  hide(): void;
}

export interface SkToastHandle {
  show(text: string): void;
  hide(): void;
}

export interface SkToastProps {
  duration?: number;
  kind?: 'warn';
  className?: string;
  ref?: Ref<SkToastHandle>;
}

export function SkToast({ duration, kind, className, ref }: SkToastProps) {
  const [host, setHost] = useHost<ToastElement>();
  useImperativeHandle(ref, () => ({ show: (text) => host?.show(text), hide: () => host?.hide() }), [
    host,
  ]);
  return createElement('sakuga-toast', { ref: setHost, duration, kind, className });
}

export function SkNotice({
  notice,
  duration,
  className,
}: {
  notice: { message: string } | undefined;
  duration?: number;
  className?: string;
}) {
  const [host, setHost] = useHost<ToastElement>();
  useEffect(() => {
    if (notice) host?.show(notice.message);
  }, [notice, host]);
  return createElement('sakuga-toast', { ref: setHost, kind: 'warn', duration, className });
}
