import { createElement, useEffect, type RefObject } from 'react';
import { useHost, useListeners } from './useElement';
import { useLink } from './useLink';

export type IconName =
  | 'walk'
  | 'photos'
  | 'catalogue'
  | 'edit'
  | 'view'
  | 'furniture'
  | 'requests'
  | 'clock-reset'
  | 'reset'
  | 'rotate-left'
  | 'rotate-right'
  | 'undo'
  | 'redo'
  | 'up'
  | 'down'
  | 'chevron-up'
  | 'chevron-down'
  | 'chevron-left'
  | 'chevron-right'
  | 'duplicate'
  | 'delete'
  | 'info'
  | 'more'
  | 'tools'
  | 'close'
  | 'camera'
  | 'gallery'
  | 'map'
  | 'expand'
  | 'collapse'
  | 'overview'
  | 'first-person';

export interface SkIconButtonProps {
  label: string;
  icon: IconName;
  dir?: 'up' | 'down' | 'left' | 'right' | 'cw' | 'ccw';
  hit?: 'puff';
  size?: 'compact';
  appearance?: 'clear';
  tone?: 'dark' | 'light' | undefined;
  backing?: boolean;
  disabled?: boolean;
  pressed?: boolean;
  href?: string;
  title?: string;
  tip?: string | undefined;
  tipAt?: 'below' | undefined;
  tipAlign?: 'start' | 'end' | undefined;
  className?: string;
  onClick?: (() => void) | undefined;
  hostRef?: RefObject<HTMLElement | null>;
}

export function SkIconButton({
  label,
  icon,
  dir,
  hit,
  size,
  appearance,
  tone,
  backing,
  disabled,
  pressed,
  href,
  title,
  tip,
  tipAt,
  tipAlign,
  className,
  onClick,
  hostRef,
}: SkIconButtonProps) {
  const [host, setHost] = useHost<HTMLElement>();
  useListeners(host, { click: onClick && (() => onClick()) });
  useLink(host, href);
  useEffect(() => {
    if (hostRef) hostRef.current = host ?? null;
  }, [host, hostRef]);
  return createElement('sakuga-icon-button', {
    ref: setHost,
    label,
    icon,
    dir,
    hit,
    size,
    appearance,
    tone,
    backing: backing || undefined,
    href,
    pressed,
    title: tip ? undefined : (title ?? label),
    tip,
    'tip-at': tipAt,
    'tip-align': tipAlign,
    className,
    disabled: disabled || undefined,
  });
}
