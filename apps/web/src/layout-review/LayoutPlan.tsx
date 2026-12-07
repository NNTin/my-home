import { length, sub, type HomeModel } from '@my-home/shared';
import type { GeometryEdits } from '@my-home/shared/layout';
import { useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { dragOpening, dragRoomEdge, roomDragLimit, type DragGeometry } from './dragGeometry';
import { drawPlan, pickPlan, planGeometry, planProjection, type Projection } from './layoutPlan';

type PlanPointer = PointerEvent<HTMLCanvasElement>;
type Size = { width: number; height: number };

function usePlanSize() {
  const ref = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState<Size>();
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    const measure = () => {
      const { width, height } = node.getBoundingClientRect();
      if (width > 0 && height > 0) setSize({ width, height });
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return { ref, size };
}

function position(event: PlanPointer, projection: Projection) {
  const { left, top } = event.currentTarget.getBoundingClientRect();
  return projection.unproject([event.clientX - left, event.clientY - top]);
}

interface Props {
  model: HomeModel;
  framing: HomeModel;
  floor: string;
  selected: string;
  disabled: boolean;
  onSelect(key: string): void;
  onPreview(edits: GeometryEdits | undefined): void;
  onCommit(edits: GeometryEdits): void;
}

interface Drag {
  pointer: number;
  projection: Projection;
  origin: ReturnType<typeof position>;
  change: DragGeometry;
  last?: GeometryEdits;
}

function usePlanDrag(props: Props, plan: ReturnType<typeof planGeometry>, projection?: Projection) {
  const { disabled, model, selected, onSelect, onPreview, onCommit } = props;
  const drag = useRef<Drag | undefined>(undefined);
  const [limited, setLimited] = useState(false);
  useLayoutEffect(() => () => onPreview(undefined), [onPreview]);

  function start(event: PlanPointer) {
    if (!projection || disabled || event.button !== 0 || drag.current) return;
    setLimited(false);
    const origin = position(event, projection);
    const picked = pickPlan(plan, selected, origin, 14 / projection.pixelsPerMetre);
    onSelect(picked.selected);
    const target = picked.drag;
    if (!target) return;
    const change =
      target.kind === 'edge'
        ? dragRoomEdge(model, target.edge)
        : dragOpening(model, target.mark.wall, target.mark.opening, target.handle);
    drag.current = { pointer: event.pointerId, projection, origin, change };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }

  function move(event: PlanPointer) {
    const active = drag.current;
    if (!active || active.pointer !== event.pointerId) return;
    const movement = sub(position(event, active.projection), active.origin);
    if (!active.last && length(movement) * active.projection.pixelsPerMetre < 3) return;
    const next = active.change(movement);
    setLimited(!next);
    if (!next) return;
    active.last = next;
    onPreview(next);
  }

  function finish(event: PlanPointer, commit: boolean) {
    const active = drag.current;
    if (!active || active.pointer !== event.pointerId) return;
    drag.current = undefined;
    onPreview(undefined);
    if (commit && active.last) onCommit(active.last);
  }

  return { start, move, finish, limited };
}

export function LayoutPlan(props: Props) {
  const { model, framing, floor, selected } = props;
  const { ref, size } = usePlanSize();
  const plan = useMemo(() => planGeometry(model, floor), [model, floor]);
  const projection = useMemo(
    () => size && planProjection(framing, floor, size.width, size.height),
    [framing, floor, size],
  );
  const drag = usePlanDrag(props, plan, projection);
  useLayoutEffect(() => {
    const node = ref.current;
    if (node && projection && size)
      drawPlan(node, plan, projection, selected, size.width, size.height);
  }, [plan, projection, ref, selected, size]);

  return (
    <div className="layout-plan">
      <p className="layout-plan-help" role="status">
        {drag.limited
          ? roomDragLimit
          : 'Select a room and drag a square to resize it. Drag a door or window to move it, or drag an end to resize it.'}
      </p>
      <canvas
        ref={ref}
        className="layout-plan-surface"
        aria-label="Floor plan editing surface"
        onPointerDown={drag.start}
        onPointerMove={drag.move}
        onPointerUp={(event) => drag.finish(event, true)}
        onPointerCancel={(event) => drag.finish(event, false)}
        onLostPointerCapture={(event) => drag.finish(event, false)}
      />
    </div>
  );
}
