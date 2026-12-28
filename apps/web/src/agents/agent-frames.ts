import { useThree } from '@react-three/fiber';
import { useCallback, useEffect, useMemo, useRef } from 'react';
import { inScope, type Scope } from '../scope/scope';
import { LOOP_FPS } from './figure';
import type { FigureLayout } from './figure-layout';

export function useLoopFrames(
  invalidate: () => void,
  ambient?: () => void,
): (fps?: number) => void {
  const loop = useRef<{ scope: Scope | undefined; pending: boolean }>({
    scope: undefined,
    pending: false,
  });
  useEffect(
    () =>
      inScope((scope) => {
        const own = loop.current;
        own.scope = scope;
        own.pending = false;
        scope.listen(document, 'visibilitychange', () => {
          if (!document.hidden) invalidate();
        });
        scope.onEnd(() => {
          own.scope = undefined;
        });
      }),
    [invalidate],
  );
  return useCallback(
    (fps = LOOP_FPS) => {
      const own = loop.current;
      if (own.pending || !own.scope || document.hidden) return;
      own.pending = true;
      own.scope.after(1000 / fps, () => {
        own.pending = false;
        ambient?.();
        invalidate();
      });
    },
    [invalidate, ambient],
  );
}

export function useNameTags(
  named: boolean,
  layout: FigureLayout,
  tags: Map<string, HTMLDivElement>,
): void {
  const parent = useThree((s) => s.gl.domElement?.parentElement ?? null);
  const names = useMemo(
    () => [...layout.plain, ...layout.instanced].map(({ entityId, name }) => ({ entityId, name })),
    [layout],
  );
  useEffect(() => {
    if (!named || !parent) return;
    const layer = document.createElement('div');
    layer.className = 'room-labels agent-names';
    layer.setAttribute('aria-hidden', 'true');
    for (const { entityId, name } of names) {
      const tag = document.createElement('div');
      tag.className = 'room-label agent-name';
      tag.dataset.agent = entityId;
      tag.textContent = name;
      tag.style.visibility = 'hidden';
      layer.append(tag);
      tags.set(entityId, tag);
    }
    parent.append(layer);
    return () => {
      layer.remove();
      tags.clear();
    };
  }, [named, parent, names, tags]);
}
