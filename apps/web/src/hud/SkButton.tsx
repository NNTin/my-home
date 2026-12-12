import { createElement, useImperativeHandle, type ReactNode, type Ref } from 'react';
import { useHost, useListeners } from './useElement';
import { useLink } from './useLink';

interface ButtonElement extends HTMLElement {
  done(hold?: number): void;
}

export interface SkButtonHandle {
  done(hold?: number): void;
}

export interface SkButtonProps {
  children: ReactNode;
  variant?: 'primary' | 'secondary';
  size?: 'compact';
  appearance?: 'clear';
  tone?: 'dark' | 'light' | undefined;
  backing?: boolean;
  type?: 'button' | 'submit';
  disabled?: boolean;
  pressed?: boolean;
  expanded?: boolean;
  href?: string;
  navigation?: 'app' | 'document';
  title?: string;
  'aria-label'?: string;
  className?: string;
  onClick?(): void;
  ref?: Ref<SkButtonHandle>;
}

export function SkButton({
  children,
  variant,
  size,
  appearance,
  tone,
  backing,
  type,
  disabled,
  pressed,
  expanded,
  href,
  navigation,
  title,
  'aria-label': ariaLabel,
  className,
  onClick,
  ref,
}: SkButtonProps) {
  const [host, setHost] = useHost<ButtonElement>();
  useListeners(host, { click: onClick && (() => onClick()) });
  useLink(host, href, { document: navigation === 'document' });
  useImperativeHandle(ref, () => ({ done: (hold) => host?.done(hold) }), [host]);
  return createElement(
    'sakuga-button',
    {
      ref: setHost,
      variant,
      size,
      appearance,
      tone,
      backing: backing || undefined,
      type,
      href,
      pressed,
      expanded: expanded === undefined ? undefined : String(expanded),
      title,
      label: ariaLabel,
      className,
      disabled: disabled || undefined,
    },
    children,
  );
}
