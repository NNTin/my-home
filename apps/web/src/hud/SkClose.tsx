import { useRef } from 'react';
import { useCloseLayer } from '../keys/closeLayers';
import { SkIconButton, type SkIconButtonProps } from './SkIconButton';

type Passed = Pick<SkIconButtonProps, 'appearance' | 'backing' | 'tone' | 'disabled'>;

export interface SkCloseProps extends Passed {
  thing: string;
  onClose?: (() => void) | undefined;
  layer?: boolean;
  className?: string;
}

export function SkClose({ thing, onClose, layer = false, className, ...look }: SkCloseProps) {
  const host = useRef<HTMLElement | null>(null);
  useCloseLayer(() => onClose?.(), host, layer && !look.disabled);
  return (
    <SkIconButton
      size="compact"
      icon="close"
      label={`Close ${thing}`}
      className={className ? `sk-close ${className}` : 'sk-close'}
      onClick={onClose}
      hostRef={host}
      {...look}
    />
  );
}
