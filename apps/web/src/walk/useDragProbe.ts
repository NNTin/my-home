import { useEffect, useMemo, useRef } from 'react';
import { setEditMode } from '../editMode/editMode';
import type { EditorItem } from '../editor/item';
import { mountingOfItem } from '../editor/item';
import { moveItem, typeOf, type EditorContext } from '../editor/operations';
import type { Vec2 } from '../geom/types';
import { usePerfShown } from '../quality/perfSwitch';
import { countViewerRender } from '../quality/renderCount';
import { createDragProfile, noDragProfile, type DragProfile, type DragReport } from './dragProfile';

export interface DragDriver {
  begin(): string | undefined;
  select(): string | undefined;
  move(offset: Vec2): void;
  cancel(): void;
  where(id: string): Vec2 | undefined;
  report(): DragReport;
  reset(): void;
}

declare global {
  interface Window {
    __myHomeDrag?: DragDriver;
  }
}

export interface DragProbeSource {
  ctx: EditorContext;
  items: EditorItem[];
  revision: number;
  handlers: {
    onSelect(id: string | undefined): void;
    onMoveStart(id: string): void;
    onMove(id: string, target: Vec2): void;
  };
  cancel(): void;
}

const motions = new Set<(moving: boolean) => void>();

export function useDragMotion(governor: { setMoving(source: string, moving: boolean): void }) {
  useEffect(() => {
    const motion = (moving: boolean) => governor.setMoving('drag', moving);
    motions.add(motion);
    return () => void motions.delete(motion);
  }, [governor]);
}

export const DRAG_REACH = 0.3;
const DRAG_LEAST = 0.05;

function reachOf(ctx: EditorContext, items: EditorItem[], item: EditorItem): number {
  const { x, z } = item.position;
  return Math.max(
    ...[DRAG_REACH, -DRAG_REACH].map((along) => {
      const moved = moveItem(ctx, items, item, [x + along, z + along]);
      return moved.ok ? Math.hypot(moved.item.position.x - x, moved.item.position.z - z) : 0;
    }),
  );
}

export function dragItemOf(ctx: EditorContext, items: EditorItem[]): EditorItem | undefined {
  const floor = items
    .filter((item) => mountingOfItem(item) === 'floor' && !typeOf(ctx, item)?.open)
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return floor.find((item) => reachOf(ctx, items, item) > DRAG_LEAST) ?? floor[0];
}

export function useDragProfile(): DragProfile {
  const shown = usePerfShown();
  return useMemo(() => (shown ? createDragProfile() : noDragProfile), [shown]);
}

export function useDragProbe(profile: DragProfile, source: DragProbeSource): void {
  countViewerRender();
  const latest = useRef(source);
  useEffect(() => {
    latest.current = source;
  });
  useEffect(() => {
    profile.count('commits');
  }, [profile, source.revision]);
  useEffect(() => {
    if (!profile.on) return;
    let drag: { id: string; at: Vec2 } | undefined;
    window.__myHomeDrag = {
      begin() {
        const item = dragItemOf(latest.current.ctx, latest.current.items);
        if (!item) return undefined;
        setEditMode(true);
        profile.reset();
        drag = { id: item.id, at: [item.position.x, item.position.z] };
        latest.current.handlers.onMoveStart(item.id);
        motions.forEach((motion) => motion(true));
        return item.id;
      },
      select() {
        const item = dragItemOf(latest.current.ctx, latest.current.items);
        if (item) latest.current.handlers.onSelect(item.id);
        return item?.id;
      },
      move([dx, dz]) {
        if (!drag) return;
        const { id, at } = drag;
        profile.count('drags');
        profile.time('collision', () =>
          latest.current.handlers.onMove(id, [at[0] + dx, at[1] + dz]),
        );
      },
      cancel() {
        drag = undefined;
        latest.current.cancel();
        motions.forEach((motion) => motion(false));
        setEditMode(false);
      },
      where(id) {
        const item = latest.current.items.find((i) => i.id === id);
        return item && [item.position.x, item.position.z];
      },
      report: () => profile.report(),
      reset: () => profile.reset(),
    };
    return () => {
      delete window.__myHomeDrag;
    };
  }, [profile]);
}
