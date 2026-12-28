import { createContext, use, type ReactNode } from 'react';
import { SkClose } from './SkClose';

export const InSheet = createContext(false);

export interface SurfaceHeadProps {
  title: ReactNode;
  thing: string;
  onClose?: (() => void) | undefined;
  layer?: boolean;
  minor?: boolean;
}

export function SurfaceHead({ title, thing, onClose, layer, minor }: SurfaceHeadProps) {
  const inSheet = use(InSheet);
  if (inSheet && !minor) return null;
  return (
    <div className="surface-head">
      {minor ? <strong>{title}</strong> : <h1>{title}</h1>}
      {onClose && <SkClose thing={thing} onClose={onClose} layer={layer ?? false} />}
    </div>
  );
}
