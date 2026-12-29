import type { PieceEmitter } from '../catalog/types';

export interface MountedLight {
  mounting?: 'floor' | 'wall' | 'ceiling' | undefined;
  emitters?: readonly PieceEmitter[] | undefined;
  selected?: boolean;
}

export const isCeilingLight = (item: MountedLight): boolean =>
  item.mounting === 'ceiling' && (item.emitters?.length ?? 0) > 0;

export function ceilingLightsSplit<T extends MountedLight>(
  items: readonly T[],
  shown: boolean,
): { drawn: readonly T[]; unseen: readonly T[] } {
  if (shown || !items.some(isCeilingLight)) return { drawn: items, unseen: [] };
  const drawn: T[] = [];
  const unseen: T[] = [];
  for (const item of items) (isCeilingLight(item) && !item.selected ? unseen : drawn).push(item);
  return { drawn, unseen };
}
