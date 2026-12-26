import { useEffect, useMemo, useState } from 'react';
import { measured } from '../loading/sceneSteps';
import { inScope } from '../scope/scope';
import type { EditorItem } from './item';
import { collisions, type EditorContext } from './operations';

type Collisions = ReturnType<typeof collisions>;

const NONE: Collisions = new Map();
export const IDLE_FALLBACK_MS = 2000;

export function useCollisions(
  ctx: EditorContext,
  items: EditorItem[],
  editing: boolean,
): Collisions {
  const [idle, setIdle] = useState(false);
  useEffect(
    () =>
      inScope((scope) => {
        scope.idle(() => setIdle(true), IDLE_FALLBACK_MS);
      }),
    [],
  );
  const wanted = idle || editing;
  return useMemo(() => {
    if (!wanted) return NONE;
    const found = measured('collisions', () => collisions(ctx, items));
    return found.size > 0 ? found : NONE;
  }, [wanted, ctx, items]);
}
